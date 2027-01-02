# DrowsyCraft — Roadmap & Android/Play Store guide

_Last updated: 2026-12-24. Working plan; update it as decisions change instead of letting it rot._

## Where we are (checkpoint)

- **Live**: v147 on GitHub Pages, https://luisreyes22-alt.github.io/rest-roster/. Screens: Home, Box, Dream Team, Add (with
  scanning), What you're missing, Compare, Seeds & Mints, Who can go, Island plan, Nap Island, Events, Board. All but the two newest had a design review (v67 to v81).
- **Architecture**: app.jsx built to app.js with esbuild, pure logic in tested modules, cache-first sw.js. See AGENTS.md.
- **Data**: localStorage on each device, plus optional Google sync (Firebase) for accounts in the `allowed` list.
- **Just finished**: the sync, Board and reminder review (v88, v89). The new firestore.rules went live 2026-12-23, after
  passing in the Rules Playground.
- **To confirm**: the first automatic 9 p.m. reminder, and posting a number from a phone under the new rules.
- **Known debt**: the Board is one shared text, so its members can rewrite results; src/ and index.vite.html are an
  unused Vite scaffold.
- **Undecided**: opening sync to anyone (needs new rules and abuse limits), Google sign-in from the iPhone home screen,
  Play Store.

## Next features (priority order)

### Done 2026-12-14 (v58): User accounts — Firebase, only accounts in the `allowed` list (see decision log)
Let people sign in and keep their roster in the cloud, so it's the same on phone and computer.
- **Chosen:** Firebase (Google sign-in + Firestore), still hosted on GitHub Pages. Alternatives considered: Supabase (free plan pauses when idle, offline mode to build),
  each user's Google Drive (hard to share between players), own server (too much upkeep).
- **Who:** only the group, through the `allowed` list. Opening it to anyone would need a privacy policy
  and abuse protection.
- **Design:** sign-in is optional and the app works as today without it. First sign-in uploads the
  local roster; if the account already has one, ask before merging or replacing. Security rules let
  each user reach only their own data, and they can delete their account.
- **Steps:** 1) Luis creates the Firebase project with Claude's guidance. 2) Sign-in and security rules.
  3) Roster sync, with offline edits. 4) First-sign-in merge. 5) Account deletion. 6) Maybe: shared Board.

Items 1-6 below are done or superseded; see the decision log.

### 1. Shiny support (Omar's feedback — small, do first)
- "Is shiny" toggle in Add/Edit (today the flag only exists on
  screenshot-imported entries; manual entry can't set it). Sparkle marker
  on cards and Pokedex tiles.
- Shiny sprites: PokeAPI repo has `sprites/pokemon/other/home/shiny/{id}.png`
  — same id map. `spriteUrl(species, isShiny)`; Pokedex tile goes shiny if
  any owned copy is shiny.
- Estimate: one short session.

### 2. Team Builder v2: multi-axis scoring + best-achievable-dish (agreed 2026-07-08)
The earlier "+4 tiebreak" fix didn't dethrone Sango because it isn't a tie:
Sango's raw totalScore (52.1) leads the #2 skill specialist by 8.7 points,
driven by Charge Strength M Lv.7's curve (7.79, steepest in the game data,
worth 15.6 pts vs Ingredient Magnet S Lv.7's 8.0) — the formula scores skill
*growth curves*, not skill *function*, and the reserved "Skills / Utility"
slot hands the seat to the top scorer unconditionally.

Redesign (decisions confirmed with Luis):
- **Four axes per candidate**: Dish (estimated needed-ingredients/HOUR for
  the target recipe: helps/hr × ingredient% × matching level-gated slots —
  production rate, not binary can/can't), Cooking-support skills (main
  skills classified by FUNCTION: magnet/draw/pot-size/tasty-chance/assist =
  cooking; E4E/cheer/charge-energy = sustain; Extra Helpful/Helper Boost =
  helper; Charge Strength/Berry Burst = strength; shards/metronome/etc =
  neutral — curve value × function weight), Berry (island match × berry
  output), Meta (species tier from RaenonX's community tier list, kept as a
  small local meta-tiers.json snapshot refreshed manually — no backend).
- **Fixed dish-first weights**: Dish > cooking-support > berry > meta.
  Meta is a light tiebreak between otherwise-similar picks, per Luis.
- **No reserved slots**: greedy pick of 5 with MARGINAL dish value — each
  pick decrements expected coverage of the recipe's remaining ingredient
  demand, so redundant stackers lose value and coverage wins. Any specialty
  can fill any seat (a Berries mon that feeds the dish beats an Ingredients
  mon that doesn't). Roles become descriptive labels of each pick's
  dominant axis; pickReason keeps the numbers for auditability.
- **Best-achievable-dish mode**: evaluate every recipe as (recipe value ×
  roster's real expected coverage), recommend the best dish+team combos
  instead of making Luis guess which dish to select.
- Sango note: he still earns herb-dish seats honestly (Ingredient Finder M,
  fast helps, Fiery Herb×2 rolls) — the fix removes his *guaranteed* seat,
  it doesn't ban him.
- Tests to freeze: monopoly regression (pure-strength mon with zero dish
  contribution can't beat a dish contributor under dish-first weights),
  coverage-beats-redundancy, marginal decay, best-dish sanity.
- Sync chore: formulas.cjs edits must be copied to formulas.js +
  public/formulas.js (see header comment in formulas.cjs).
- Estimate: 1-2 sessions (axes+greedy first, then best-dish, then meta
  tiers seeding).

### 3. Berry icons in Expert Mode pickers
Users don't know berries by name. Native `<select>` can't render images, so
replace the 3 berry dropdowns with a chip/grid picker showing berry sprites
(PokeAPI item sprites: `sprites/items/{slug}-berry.png`, e.g. `oran-berry`)
+ name. Needs a small berry-name→slug map (18 berries). Follow existing
design tokens; reuse the disabled/dedup logic the selects have today.
- Estimate: half a session.

### 4. Pokedex expansion: full dex, filters, regions
- Show ALL Pokemon Sleep species (232 in gameData), not just owned — owned
  tiles full color with count badge, unowned grayed/silhouette style.
  (Supersedes the earlier "owned only" decision — Luis changed it.)
- Filter bar: Owned / All / Missing; possibly specialty filter later.
- Group by region with section headers, derived from pokedexNumber ranges:
  Kanto 1–151, Johto 152–251, Hoenn 252–386, Sinnoh 387–493, Unova 494–649,
  Kalos 650–721, Alola 722–809, Galar 810–905, Paldea 906+. (Forms like
  Alolan/Paldean keep their base dex number — they'll sit with their line.)
- Estimate: one session.

### 5. Compare from roster: same-species duels
Compare is entry-form-only today. Add a roster-driven path:
- In the Pokedex expanded species panel (and/or Roster), when you own 2+ of
  a species, a "COMPARE THESE X" button loads them straight into the
  Compare tab.
- Compare view needs to accept roster members (it already renders
  PokemonCards with rank badges — mostly wiring + a "clear" that doesn't
  touch the roster).
- Estimate: half a session.

### 6. Weekly results board (Omar's feedback — the big one)
Replaces the manual log kept since Aug 2024 (~100 weeks, 3 players: Omar,
Luis, Jeriel). Reference implementation + full seed data:
`C:\Users\luisr\Downloads\PokemonSleepBoard.jsx.tsx` (a Claude artifact —
DO NOT port directly: Tailwind/recharts/lucide/window.storage don't exist
here. Rebuild with our tokens; no emojis, Tabler icons).

Keep these concepts from it:
- Week entries: date-range label, island, winner(s) (ties split 0.5),
  optional dish type / winner RP / closeness margin / note.
- Standings, current + best streaks, wins-by-island chart, dish counts,
  RP records; shiny logbook per player with pre-history base counts.

Implementation plan:
- New "Board" tab. Own localStorage key + the same export/import JSON
  pattern as the roster (each device keeps a copy; one person is the
  scribe — no backend, consistent with the individual-use decision; the
  Board is the shared *scoreboard* they already keep, not rival rosters).
- `scripts/convert-board-seed.cjs`: parse SEED_WEEKS from the artifact into
  `board-history.json` (**gitignore it** — personal data). Island code map:
  P = "Old Gold Power Plant", Exp = "Greengrass Isle (Expert Mode)",
  Mix stays a special value.
- Charts as plain CSS bars (RadarBar-style), no chart library.
- Estimate: 2 sessions (data model + CRUD + standings; then stats/streaks/
  shiny log + polish).

### 7. Testing foundation (before Play Store work)
- Extract pure functions (totalScore, scoreSubskills, natureMods,
  individualIngredientPool, buildTeam pick logic) into a module tested with
  `node --test` — no framework install. Freeze the component-rounding
  behavior in a test. First step toward a real build; on the critical path.

### 8. Build step (Vite) — before Android packaging
- Done in part on 2026-12-14 (v57): app.jsx is translated ahead of time into app.js, so the
  in-browser Babel is gone. A full Vite build (modules) is still open.

## Android / Play Store guide (Luis's homework)

**Chosen path: TWA (Trusted Web Activity) via Bubblewrap.** The app is
already an installable PWA on HTTPS — TWA wraps exactly that, one codebase,
and teaches the standard web→Android pipeline. Capacitor only if native
APIs become necessary. React Native = rewrite, rejected.

### ⚠️ Legal reality, read first
Pokemon is The Pokemon Company's IP and they enforce aggressively. A public
Play listing built around Pokemon Sleep, showing Pokemon artwork (PokeAPI
sprites are copyrighted art), is likely to be rejected or taken down —
possibly with a developer-account strike. **Target: Internal/Closed testing
tracks** (private, invite-only, up to 100 testers) — the full Play Console
pipeline (signing, review, releases) without the takedown risk. A future
truly-public app should be original IP; everything learned transfers.

### One-time setup
1. **Google Play Console**: play.google.com/console → personal developer
   account, $25 one-time, ID verification. Note: new personal accounts must
   run a closed test with 12 testers for 14 days before any production
   release — irrelevant on testing tracks, but know it exists.
2. **Install**: JDK 17 (Temurin), Android Studio (SDK + emulator), then
   `npm i -g @bubblewrap/cli` (it can also download its own JDK/SDK).
3. **Privacy policy URL**: required even for zero-collection apps. A
   one-paragraph page on the Pages site ("all data stays on your device")
   suffices.

### PWA polish before wrapping (Claude work, listed for planning)
- **Maskable icon**: current icons are a raw photo marked "any maskable" —
  Android will crop it. Make a proper maskable variant (pug face centered
  in safe zone, padded background).
- **assetlinks.json** at `.well-known/assetlinks.json` on the Pages site so
  the TWA runs full-screen (Bubblewrap generates the fingerprint).
- Lighthouse PWA clean pass; store screenshots; Vite build first (above).

### Packaging loop
```
bubblewrap init --manifest https://luisreyes22-alt.github.io/rest-roster/manifest.json
bubblewrap build   # produces signed .aab/.apk + keystore
```
- **Back up the keystore + passwords outside the repo** — losing it means
  never updating the app again.
- Play Console → create app → upload .aab to **Internal testing** → add
  tester emails (Omar, Jeriel) → install via link. Web deploys update
  content instantly; only manifest/icon/URL changes need a new .aab.

### Working setup

Open the repo folder in the coding agent (Codex or Claude Code). The rules for working here are in AGENTS.md.

## Decision log
- 2026-07-06: rival-roster features rejected — individual use. (The Board
  is the shared scoreboard they already keep, not that.)
- 2026-07-07: TWA/Bubblewrap over Capacitor/RN; target Play testing tracks,
  not public production (Pokemon IP risk).
- 2026-07-07: tests + Vite build ordered before Android packaging.
- 2026-07-07: Pokedex switches from owned-only to full dex with filters +
  region grouping (user decision, supersedes 2026-07-06 choice).
- 2026-07-17: bugfix - regular "Greengrass Isle" (not Expert Mode) also draws
  3 favorite berries weekly in-game (1 main + 2 sub, same draw shape as
  Expert Mode) but with NO random bonus category - each favorite berry just
  doubles its own base value/strength, no speed change. The team builder
  previously had no way to take this into account (the island was modeled as
  a flat "accepts all berries", so picking no berries meant the berry axis
  ignored which 3 berries actually dropped that week). Added
  `weeklyBerries: true` to gameData.json's "Greengrass Isle" entry (distinct
  from "Greengrass Isle (Expert Mode)"'s `expert: true`), reused the existing
  3-berry-picker UI (mainBerry/subBerry1/subBerry2 state) without the
  random-bonus dropdown, and doubled the flat berry-axis bonus in
  `buildTeam`'s `berryAxis` for a matching mon. See formulas.js/.cjs,
  public/formulas.js, app.jsx's TeamView, and the new tests in
  tests/formulas.test.cjs.
- 2026-07-17: Team Builder audit (docs/AUDIT_TEAM_BUILDER_2026-07-17.md) run
  against RaenonX/Neroli's Lab/Serebii mechanics to check whether the
  recommended team is actually optimal. Phase 1 fix landed: nature's speed
  modifier was being double-counted. `p.frequency` is entered straight off
  the Pokemon's in-game info screen, which the game already computes with
  level, nature AND subskills applied (only energy is excluded) - confirmed
  by the game's own display behavior (a neutral nature shows unchanged speed
  only because its equal buff/nerf cancel, which is meaningless unless
  nature is already baked into what's shown) and by the app's own form
  copy ("Auto-filled with the species base - adjust it if your Pokémon
  differs"). `totalScore`, `ingredientRate`, `ingredientRatesByName`, and
  `buildTeam`'s `baseAxis` were all re-multiplying `natureMods().speed` into
  helps/hour on top of that already-modified frequency, silently inflating
  every +speed mon's estimated output (and deflating every -speed mon) by
  ~10%. Removed the redundant multiplication everywhere helps/hour is
  computed; `mods.speed` still exists on `natureMods()` for reference but
  must never be multiplied into a rate again. `mods.skill` (main-skill
  chance) and `mods.ing` (ingredient finding) are untouched - those aren't
  reflected in the displayed frequency. Added a regression test pinning a
  Speed-of-help nature (paired with an Energy-recovery nerf, which this
  score model doesn't touch) to produce identical helps/hour as a neutral
  nature at the same stored frequency. Remaining audit phases (real-unit
  berry/skill axes, energy modeling, team-level legendary synergies like
  Helper Boost/Bad Dreams, greedy+swap search) are tracked in the audit doc,
  not yet started.
- 2026-07-17: Team Builder audit phase 2 landed - berry and skill axes now
  score in real per-hour units instead of arbitrary points, sourced from
  Neroli's Lab (common/src/utils/rp-utils/rp.ts berryFactor/skillFactor,
  common/src/utils/stat-utils/stat-utils.ts
  calculateNrOfBerriesPerDrop/calculateSkillPercentage - not guessed).
  `berryRate(p)`: berries/help now depends on specialty (Berries/All find 2,
  others 1) plus Berry Finding S (+1), berry value now scales with the
  PRODUCING pokemon's level via the game's actual max(linear, compounding)
  curve (previously assumed flat per-berry value - level scaling was a real
  gap, not the guess the original audit worried about), and a help proc is
  either an ingredient proc or a berry proc, never both, so berry throughput
  scales with `(1 - ingredientChance)`. `skillActivationRate(p)`: activations/
  hour from species `skillPercent` x nature x Skill Trigger S/M subskills
  (+18%/+36%, additive, same shape as Ingredient Finder) - `cookingSkillScore`
  now multiplies this real activation rate into the curve-value x
  function-weight score instead of only ranking by curve position, so two
  mons with the same main skill no longer score identically regardless of how
  often either actually fires. Also discovered while reading Neroli's Lab
  source: favorite-berry doubling isn't Greengrass/Expert-only - a FIXED
  island's 3-berry list is itself a standing favorite set (only Greengrass
  redraws weekly), so `buildTeam`'s berry axis now doubles for any accepted
  berry on a fixed island too, not just Greengrass/Expert matches.
  Real berry units (35-540/hr) dwarf the old arbitrary point scale, which
  would have let a strength-focused berry build always outrank real dish
  contributors even mid-recipe - `TEAM_AXIS_WEIGHTS.berry` was split into
  `berryWhenDish` (0.03, a light nudge, preserving the agreed dish-first
  priority from #2 above) and `berryWhenNoDish` (0.15, lets berries actually
  dominate a general/strength-focused build with no recipe selected).
  `skills` weight raised 0.8 -> 8 to match the new real activation-rate-scaled
  range (skills fire rarely - most mons sit under ~0.5 raw, ceiling ~2 for a
  maxed high-skillPercent specialist). The Expert Mode "random bonus
  category" multiplier (1.25x) remains an unsourced estimate - community
  material doesn't publish its exact magnitude; flagged in both the code
  comment and the audit doc as not to the same sourcing standard as the rest
  of this axis. Added regression tests for berry value level-scaling,
  berries-per-drop by specialty/Berry Finding S, Skill Trigger M/nature
  raising activation rate, and fixed-island favorite-berry doubling. All 23
  formula tests pass. Energy modeling (audit finding B) and team-level
  legendary synergies (finding F) remain unstarted.
- 2026-07-17: Team Builder audit phase 3 landed - Helper Boost
  (Raikou/Entei/Suicune) team synergy now actually influences which Pokemon
  `buildTeam` picks, not just a post-hoc note. The greedy loop is
  forward-only and can't see that a candidate's Helper Boost value depends on
  teammates picked AFTER it, so a bounded local-search pass runs once the
  greedy team is built: it re-evaluates whole 5-member sets (reusing the
  exact same dish/skills/berry math against a fresh local demand/decay state,
  see `evaluateTeamSet`) and swaps in a bench candidate whenever it raises the
  team's total, capped at 2 passes. `HELPER_BOOST_TABLE` (Serebii-sourced,
  helps-per-activation by skill level x same-type teammate count) drives
  `helperBoostAxisBonus`, which distributes the extra helps/hour evenly
  across the team (undocumented in-game which teammate "gets" a given help,
  so this is a stated assumption) and folds them into each member's own
  dish/skills/berry axis value in proportion to how much their OWN helps/hour
  would grow - deliberately avoids inventing a cross-unit "helps to axis
  points" conversion constant. Verified with a controlled test: holding a
  candidate's own stats completely constant, it loses its seat to a
  type-matching alternative only when Helper Boost is active on the carrier,
  proving the swap is driven by the synergy and not incidental stat
  differences. Guarded behind `roster.some(mainSkill === "Helper Boost")` so
  rosters without a Helper Boost carrier (the common case) skip the expensive
  pass entirely - cut `bestAchievableDish` on a 154-mon test roster (Luis's
  real roster, which has 3 Entei/2 Suicune/1 Raikou/2 Cresselia/1 Darkrai)
  from ~1.7s to ~250ms for non-legendary rosters, ~1.6s when Helper Boost is
  present (76 recipes each).
  Bad Dreams (Darkrai) and Lunar Blessing (Cresselia) are surfaced as
  qualitative `result.tips` strings instead of scored - both need an energy
  model (audit finding B) to quantify honestly, which this codebase doesn't
  have yet, and this project's standing rule is real formulas, not guessed
  magnitudes. Helping Bonus subskill (-5% team frequency per holder, sourced
  exactly from Neroli's Lab) also gets a qualitative tip rather than a scored
  axis change, since its interaction with each holder's own 35% subskill
  speed cap would need decomposing their displayed frequency back into
  base/nature/subskill components to model precisely - deferred, not guessed.
  New `result.tips` array rendered in TeamView (app.jsx) alongside the
  existing `warnings` block, visually distinct (info-blue vs warning-amber).
  Added 6 regression tests (Helper Boost table lookup, the controlled
  stat-held-constant swap test, tip generation for Helper Boost/Bad
  Dreams/Lunar Blessing/Helping Bonus, subskill-lock gating). All 29 formula
  tests pass. Energy modeling (B) remains the one unstarted audit item;
  Bad Dreams/Lunar Blessing/Helping Bonus quantification is now explicitly
  blocked on it rather than silently missing.
- 2026-07-17: Team Builder audit phase 4 landed - `bestAchievableDish` gained
  an optional `potSize` filter (5th positional arg, omit for unchanged
  behavior) that skips recipes needing more ingredient slots than the pot
  can hold, and exposes `fullValueAtMaxLevel` on each ranked entry using
  gameData's existing `recipe.valueMax` (no new data needed). Ranking still
  uses the conservative level-1 `fullValue`, not a guessed player recipe
  level - this app has no per-recipe level tracking UI, and guessing a level
  would violate the project's real-formulas-not-guesses rule; the maxed
  figure is only surfaced as context, e.g. "achievable · X% of Y (maxed
  recipe level: Z)". Wired a "Pot size (optional)" number input into
  TeamView above the achievable-dish button (app.jsx) - blank means no
  filter, same as omitting the argument. Added 2 regression tests (maxed
  value is never below level-1 value; potSize excludes oversized recipes and
  is a true no-op when omitted, preserving the existing "ranks every recipe"
  test). All 31 formula tests pass.
  This closes out the 2026-07-17 Team Builder audit's four planned phases.
  The one remaining open item from the audit is B (energy modeling), which
  Bad Dreams/Lunar Blessing/Helping Bonus quantification and a more accurate
  throughput estimate for "no sustain skill" teams are now explicitly
  blocked on - see docs/AUDIT_TEAM_BUILDER_2026-07-17.md.
- 2026-07-18: bugfix - a real Pokemon (Gourgeist (Medium Variety), Luis's sole
  roster producer of Plump Pumpkin) never made the team for "\"Scary Face\"
  Pancakes" despite being the ONLY roster member able to supply that needed
  ingredient, and the app reported it as missing. Root cause: Phase 2
  (2026-07-17) put the berry axis in real Snorlax-strength units (35-540/hr),
  and even at the reduced `berryWhenDish` weight a strong Berries specialist's
  berry axis could still outscore a weak-but-sole ingredient producer's small
  marginal dish value - so the greedy loop picked the berry specialist for a
  seat instead, leaving the ingredient with zero producers on the team even
  though one existed on the roster. An uncovered ingredient makes the dish
  literally uncookable, which no amount of berry/skill value should be able
  to outrank. Fixed with a coverage-priority rule in `buildTeam`: while any
  required ingredient is still at its full original demand (nobody picked so
  far produces any of it), each pick is restricted to candidates who can
  supply one of those uncovered ingredients - normal marginal-value ranking
  only resumes once every producible ingredient has at least one producer on
  the team. Applied the same guarantee to the Helper Boost swap-improvement
  pass (`coveredIngredientCount`), which could otherwise have undone the
  greedy loop's coverage guarantee by swapping the sole producer out for a
  higher-scoring but ingredient-irrelevant pick. Verified against both the
  real reported case (Luis's 154-mon roster - confirmed the bug reproduced,
  then confirmed the fix resolves it) and a new regression test using
  gameData species, verified to fail against the pre-fix code and pass
  against the fix. All 32 formula tests pass.
- 2026-12-06: data entry automated with a local scanner (scripts/scan) instead of
  screenshots. It only views the Phone Link window; the player does the swiping, because
  automated play could put the game account at risk. OCR is Windows' built-in engine (no
  API cost). Subskill slots are located by distance from "Additional Stats" so a missed
  line can't shift the rest. Nothing reaches the roster without approval on the review
  page plus a confirm in the app's import.
- 2026-12-06: personal data moved to ../drowsycraft-personal, outside this public repo.
- 2026-12-06: gameData refresh is scripts/update-game-data.cjs (Neroli's Lab). Their data
  now shares one name between "Charge Strength S" and its range variant; the app keeps
  "... Range" because saved rosters use it. Mew's Versatile curve stays hand-made
  (upstream only has placeholders).
- 2026-12-06: scanner import files now hold the whole roster plus per-entry `_update` field
  lists (Formulas.planImport). The first version held only scanned fields for owned
  Pokemon, which left incomplete entries when imported on a device with an empty roster.
- 2026-12-06: Compare ranks by production (Formulas.production): the game's RP formula minus
  bonuses that don't help a team, now or projected to Lv. 50/60/70 with a maxed skill. It
  matched the in-game RP within 1 point for 481 of 496 real Pokemon. The old score (subskill
  tiers) still sorts the roster.
- 2026-12-06: bugfix - 11 of the 20 non-neutral natures in gameData were wrong (e.g. Gentle
  lowered main skill chance instead of raising it). They now come from Neroli's Lab.
- 2026-12-06: Roster, Pokedex and Team cards show power too, replacing the old score in the UI.
- 2026-12-06: the scanner opens in its own window from a Desktop shortcut that runs Node
  (scripts/scan/launch.cjs). A compiled .exe was dropped because antivirus removed it.
- 2026-12-06: the app connects to the scanner over http://127.0.0.1:5180/app (Roster > Scan).
  The scanner accepts only the app's own site origin, and every scan is approved in the app.
- 2026-12-06: palette revised (tokens in index.html): measured text pairs meet 4.5:1 contrast in both
  themes, orange marks Power and the main action, blue is only the Skills specialty, and --brand
  (the logo pink) is decoration only. docs/DESIGN_SYSTEM.md still lists the older values.
- 2026-12-06: Team became Dream Team (dreamteam.js + a worker). It maximizes one number, estimated
  daily strength (berries + skills + cooking, with energy), instead of weighted axes. The old
  builder zeroed non-favorite berries, nearly ignored strength skills, doubled recipe bonuses and
  mixed dish types. buildTeam/bestAchievableDish remain in formulas.js but the app no longer uses them.
- 2026-12-06: Dream Team is dish-first at Luis's request: it lists the biggest dishes the roster can
  cook (pot, day, dish type) with a team for each, instead of one strength total that depended on a
  guessed recipe level. Legendaries need a favorite berry unless they're over 15% better.
- 2026-12-06: Added Cyan Beach (Expert Mode). Expert islands carry their own `expertRules` (it's harsher
  than Greengrass's), and the data updater now reports missing expert islands too.
- 2026-12-06: Add has Scan and Enter manually tabs (Scan first on Windows). It's the same scanner
  connection as Roster's Scan button.
- 2026-12-06: Pokedex: no Missing tab; search, grouping and filters (region, sleep type, type, specialty,
  ingredient, main skill, evolution) and a Shiny Dex. Sleep types came from Serebii, since Neroli's Lab
  lacks them. Navigation uses our own Poke-themed SVG icons (no game art).
- 2026-12-06: Changing the species while editing no longer resets frequency, carry limit and ingredients.
- 2026-12-06: The scanner detects evolutions: if a scan's frequency, RP and main skill don't fit the
  species in the roster but fit one it evolves into, it proposes that species.
- 2026-12-06: Connecting DrowsyCraft to the scanner backs the roster up to the private repo automatically.
  It refuses a public repo or a roster over 10% smaller than the last backup.
- 2026-12-06: Dream Team counts Expert Mode's weekly bonus (ingredients, berries or skills), with the
  numbers from Neroli's Lab.
- 2026-12-06: Scanning works on the phone alone: Add > Scan reads a screen recording or screenshots in
  the browser (Tesseract, scanreader.js). Its rules (scanparse.js) are shared with the Windows scanner,
  which now also reads frequencies over an hour correctly when their text is split.
- 2026-12-08: Added Hisuian Growlithe and Arcanine by hand (Neroli's Lab doesn't have them yet; numbers
  from nitoyon/pokesleep-tool). `manual: true` keeps them until it does. Mew's skill got its real RP, and
  Mew and Darkrai may have empty subskill slots when scanned or entered.
- 2026-12-08: Compare's repeated species can be sorted or grouped, not only by number of copies.
- 2026-12-13: Full audit. Agreed order: 1) protect saved rosters, 2) usability (Home, fewer tabs, shorter Add
  form, dropdown arrows, larger text), 3) a build step, smaller files and automatic tests, 4) user accounts.
- 2026-12-13: Saved rosters are protected (safedata.js, tested). Opening never overwrites damaged data, and a
  daily on-device copy can bring it back. Failed saves warn, tabs stay in sync, imports are checked more strictly,
  removals and imports can be undone, failing screens show a message, and Roster reminds people to save a copy.
- 2026-12-13: Usability phase: made to feel like Pokémon Sleep for people coming from the game, with our own drawings
  and open-source type. Home, Box, Add, Dream Team and Pokédex are the tabs; Compare opens from the Box and Board from
  Home. Roster is called Box on screen (code and saved data keep `roster`). A Pokémon's page and the Add form follow the
  game's order. Screens are in the browser history, so Back works. DESIGN_SYSTEM.md was rewritten. Sub skill `rarity` in
  gameData.json was corrected to the game's gold, blue and white, since it now sets their color.
- 2026-12-13: Pokémon kept or swapped in Dream Team belong to one dish (`week.kept`). They used to count for every dish,
  so a kept team left the others with tiny recipes. The dishes offered never depend on who is kept.
- 2026-12-13: Good Camp Ticket (`week.campUntil`, `CAMP` in dreamteam.js): pot x1.5 (Sunday and pot skills included),
  help speed x1.2, Carry Limit x1.2 rounded up; values from Neroli's Lab and nitoyon. It expires by itself after 7 days. Saved
  pots above the game's biggest (87) had the ticket typed in, so they're converted once, until the next Monday.
- 2026-12-13: Seeds & Mints ranks by Power gained today (`itemGain`, `rankItem` in formulas.js), only among Pokémon that end
  up in the top quarter of their specialty. A Sub Skill Seed is random among the unlocked sub skills it can improve, so it
  uses the average. Ranking at a future level was left out to keep the screen free of settings.
- 2026-12-13: Dish and ingredient pictures are our own SVG (`dishart.js`): the game's art isn't free to use. A dish's shape comes
  from its name and its colors and toppings from its ingredients, so new recipes get a picture without extra work.
- 2026-12-13: The recording scanner reads the Lv. 30 and Lv. 60 ingredients by color (`LOOKS` in scanreader.js: 90 averaged
  numbers per ingredient, no game pictures). An unclear one stays empty instead of guessed. New ingredients in the game
  need a new entry there. Ingredients a species can't have mean it was saved wrong, so a new scan offers the right one.
  capture.ps1 measures the same grid for the PC scanner and scanreader.js names it (`nameOf`). Import entries with `_ownedOnly` never add Pokemon.
- 2026-12-13: A recording scan's progress shows on every screen (`scanNow`, `ScanBar`), kept outside App's state so the
  Box isn't drawn again several times a second. It lives in the page: closing DrowsyCraft still loses it, so the browser asks first.
- 2026-12-14: New batch of features planned in 4 releases (v52-v55): open the game + backgrounds + berry drawings;
  candies and Nap Island; events, full moon and Dream Team event weeks; sounds (off by default). v52: berries are our own
  drawings (`DishArt.berry`), no longer PokeAPI's item art; the backgrounds are drawings the players supplied.
- 2026-12-14 (v53): Candies and Nap Island. EXP table, candy EXP by Nature and Dream Shards from nitoyon's pokesleep-tool
  (MIT; Neroli's Lab has no EXP data); tests check its own numbers. Levels go to 70, the end of that table. Nap Island
  ranks by Power gained from a week there (`production` at the level reached).
- 2026-12-14 (v54): Events (`events.js`). Full moons by Meeus (ch. 49), dated in Japan time; tests check 2026's 13 dates
  and the weekday multipliers. Events are typed in by hand from the official news: only team-changing rules go in `bonus`
  (dreamteam.js `week.event`). Full-moon EXP assumes ~100 sleep EXP a night (sleep score 100) and x2/x3/x2 over the three
  nights, as nitoyon's tool does. Add new events to `EVENTS` when they're announced.
- 2026-12-14 (v55): Sounds (`sounds.js`), made with Web Audio, off by default (`pks_sound`). Played on save, scan done,
  screen change, and once on a full moon night after the first tap. This finishes the 2026-12-14 batch.
- 2026-12-14 (v56): Event forms (Holiday, Halloween, Captain) share PokeAPI's regular picture, so `PokemonSprite`
  gives them one shared background (`.event-form`, purple with sparkles). We tried drawing costumes on top; a plain
  background was preferred. A new event form only needs its name added to `isEventForm`.
- 2026-12-14 (v57): Faster start. `scripts/build-app.cjs` (esbuild, `npm run build:app`) turns app.jsx into app.js:
  only JSX is translated and spaces dropped, names kept. Phones no longer download Babel (2.7 MB) nor translate on
  every open: Home showed in ~1.3 s instead of ~2.1 s on a computer. `tests/build.test.cjs` catches a stale app.js.
- 2026-12-14 (v58): Box sync with Firebase (Google sign-in + Firestore), only the people in Firestore's `allowed`
  collection (emails kept out of the repo). One document per Pokémon holding its JSON text; localStorage stays the
  app's copy. `sync.js` decides: first sign-in uploads/downloads/asks (join, account's, device's); a device that
  synced before reconciles against fingerprints of the last agreed Box (`pks_cloud.base`), so each side's edits win
  where only it changed and the account's wins a tie. The SDK (~1 MB) loads only when signed in; sw.js lets
  Firebase traffic through uncached. Still open: a shared Board, and sign-in from an iPhone home-screen app.
- 2026-12-14 (v59): "To do this week" on Home (`weekTodo`): the top pick of Nap Island, candies
  (`bestCandySteps`: next unlock with the most Power per candy among the 20 strongest), a Good Sleep Day within 7 days
  and the seed or mint with the biggest % gain. One job per Pokemon. ~50 ms for a 500 Box on a computer, memoized.
- 2026-12-14 (v60): Good Sleep Days to the calendar. `SleepEvents.calendarFile` builds an .ics of the next 13 (all-day,
  6 p.m. reminder on the first night, UID per full moon so re-adding updates), downloaded from Events; plus a Google
  Calendar link for the next one. A subscribable feed would need the file hosted and refreshed; not worth it yet.
- 2026-12-20 (v61): shared Board, replacing the group's WhatsApp tracker. Signed-in people share `boards/main` (the same
  Board JSON, whole-text last-write-wins; merged with the device's Board the first time). Each week (`weeks/{monday}`)
  has a shared island/dish, a public "posted" list and each person's Drowsy Power in `scores/{uid}`, which the rules
  only let others read from the Monday after at noon (UTC-4, path-based so a client can't move it). The first client
  that sees revealed numbers writes the week with its winner (`Sync.closeWeek`, idempotent, late numbers rewrite it).
  Player name = `allowed/{email}.name`. Chat history up to Dec 13 is in the private board-history.json (Oct 12-18 has
  no winner in the chat). Seasons by year (`Sync.seasonOf`: the year a week ends in; old weeks carry `year`), so
  2027 starts from zero, with a Champions list per finished year. Not done: a Home reminder to post, and closing
  weeks nobody opened the Board for.
- 2026-12-20 (v62): Home audit. It was ~1,700 px on a phone with the shortcuts 1.4 screens down; now ~1,130 px.
  Shortcuts are one row of five at the top, only for screens not in the tab bar (Add and Pokedex tiles dropped,
  "Open my Box" became the "in your Box" link, the big "Open Pokemon Sleep" button dropped since the header has it).
  This week and To do rows are compacter, with shorter texts. The Box keeps its own .home-tile cards.
- 2026-12-20 (v63): Board numbers are no longer secret (the group asked): the rules let everyone allowed read
  `scores`, and This week lists everyone's Drowsy Power live, highest first, crown on who's ahead. The week still
  closes the Monday after at noon (`revealAt`) and is written with its winner as before.
- 2026-12-20 (v64): Nap Island remembers who is there (Luis's idea): `week.nap` = [{id, since (game day), ticket}]
  inside pks_week_v1, so it syncs with the Dream Team week for free. `Formulas.napStay` (tested) gives day of 7 and
  the ready day. The stay card shows progress and the expected level; "It's back" clears it and opens the page to
  update the level. To do this week shows the stay instead of a new suggestion; suggestions skip who is away.
- 2026-12-20 (v65): Sunday reminder to post on the Board (asked by Luis). Push through Firebase Cloud Messaging:
  "Remind me on Sunday" saves the phone's token in `boards/main/push/{uid}` (own doc only, rules); the public VAPID
  key is in cloud.js. `.github/workflows/board-reminder.yml` runs Monday 01:00 UTC (Sunday 9 p.m. UTC-4) and
  `scripts/board-reminder.cjs` (no packages: JWT from the FIREBASE_SERVICE_ACCOUNT secret, Firestore REST, FCM v1)
  notifies whoever has it on and hasn't posted; dead tokens are deleted. sw.js shows the push and opens the Board.
  Manual run: dry run by default, or `test_to` sends one test. GitHub may run the schedule some minutes late.
- 2026-12-20 (v66): Board reminders also Wednesday and Friday at 9 p.m. (asked by Luis, to keep updating during the
  week). All three skip whoever updated that day (`posted.at`, local day) and say the standing ("You're ahead...",
  "X leads with N; you have M"). Cron `0 1 * * 4,6,1`.
- 2026-12-20 (v67): Home design review (Luis). This week gets a Board line (`HomeBoard`: "you're ahead by 1.0M",
  "you're 2nd, X behind Y", "Y leads... Post yours"), signed-in only. News and Board are quiet `.home-row` lines so the
  Dream Team button is the one button. Your strongest shows full names on two lines; To do keeps each " · " part
  whole. Not done: a clearer "open the game" header button, a wider Home on computers.
- 2026-12-20 (v68): Board design review (Luis, all 10). Standings come first and the hand form is folded for everyone
  ("Log a week by hand"); backups moved to the bottom. Tabs, seasons and winners are `.chip` (now 44 px everywhere),
  forms use `.btn`, cards use the new `.card-title`. RP renamed Drowsy Power in the Board (the stored field is still
  `winnerRP`). "4 wins" instead of "4 pts · 4 wins" when equal; Wins by island is one table (`.board-table`);
  Shiny Log dates are a date picker shown as "Oct 2". Removing a week takes two taps (`RemoveButton`). From 1100 px
  the Standings tab is two columns (`.board-cols`), History and Shiny Log use `.card-grid`.
  Signed-in "This week" checked only in code: no account in the test browser.
- 2026-12-20 (v69): Dream Team design review (Luis, all 9). Member tools are `.chip` buttons with words (Keep, Swap,
  Leave out, Details; icons hidden under 420 px) instead of 38 px icons. Meal, bonus, day and Left out use `.chip`;
  Change week and Back to the best team are `.btn quiet`; everything 44 px. The week card says the pot and the
  favorite berries on their own lines; the ingredients card is titled "For <dish>" with Recipe / Your team finds.
  The energy warning sits under The team. From 1100 px the results are two columns (`.dt-cols`). The closing note
  no longer says events aren't counted (they are, when on). `PokemonSprite` shows the species' first letter until
  the picture is decoded, everywhere.
- 2026-12-20 (v70): Box design review (Luis, all 8). The first Pokemon row is at ~520 px on a phone instead of ~900:
  Compare and Seeds & Mints are two `.btn quiet` instead of `.home-tile` cards, "missing ingredients" is one line with
  a Show them chip (the scan hint shows only once filtered), and the backup reminder uses `Notice compact`. Under
  360 px search takes its own row (`.box-find`). `unlockName` says "Sub Skill" and "Ingredient" (game words).
  Level up shows Power at the chosen level and the % gain (`Formulas.production`). Ingredient bubbles have their
  name under them (`.bubble-item`, 64 px), everywhere they're used.
- 2026-12-20 (v71): Add design review (Luis, all 8). Number examples read "e.g. 27" and the nickname no longer
  shows the species, so an empty form doesn't look filled in. A level out of range gets `aria-invalid` and a
  `.field-error` line under it. Lv. 30/60 ingredients moved out of More details to right after Level (game order),
  so hand-added Pokemon stop arriving "missing ingredients". Game words ("Lv. 10 Sub Skill", "Main Skill"), also
  in the scan's change list. Undo is 44 px; tab icons hide under 360 px (`.add-tabs`); shiny/mint use the new
  `.check`. From 1100 px the form is two columns (`.add-page`, `.add-cols`): 1,447 px tall down to 1,078.
- 2026-12-20 (v72): Nap Island design review (Luis, all 8). With nobody there, "On Nap Island now" is one line with
  I sent one, so the first suggestion is at ~460 px instead of ~640 below a form. One ticket choice at the top (No
  ticket / With a ticket, fits 320 px) for both the list and the stay. The stay card puts It's back on its own row
  (`.nap-stay`), in two short lines; It's back can be undone (toast, 8 s). Shorter EXP note, `.card-title`, the date
  read back as "Sun, Dec 20 · 5 days ago", Save instead of a two-line button. Two columns from 1100 px (`.nap-cols`).
- 2026-12-20 (v73): Seeds & Mints design review (Luis, all 7). "Can't be undone: check its Main Skill level / Sub
  Skills / Nature in the game first" moved from the end of the list to right under what each item does. The three
  choices fit at 320 and 360 px (`.chips.fit`: under 375 px, 6 px padding and 13 px text instead of scrolling).
  Show more says how many ("Show 14 more"). Game words (Main Skill, Sub Skill, also in the Mint reasons). Species and
  specialty no longer split: the % moves to its own line instead. Mint text no longer names a Neutralizing Mint.
  Two columns from 1100 px (`.seed-list`), the best one across both.
- 2026-12-20 (v74): Compare design review (Luis, all 8). With no repeated species it lists your 8 strongest to pick from; the search stays
  while picking and results wait for a second Pokémon ("Pick at least one more to compare."). Chosen ones, Add/Done
  and Start over are 44 px `.chip`s with a round remove icon; level choice is `.chip` too. Start over moved next to the
  chips and can be undone (toast). Short `.compare-table` above the cards, best per column in green, names jump to the
  card. Ties within half a percent read "Tied for #1" / "Tied: either one is as good". "3 you have more than one of",
  "Main Skill" capitalised (also the bar label on every card). Results max 1040 px on computers; start stays narrow.
- 2026-12-20 (v75): Events design review (Luis, all 8). Events in date order around the Good Sleep Day (`EventCard`,
  "Event · dates" line with an icon, "Read the official news" as a 44 px btn quiet). The Dream Team card says when an
  event bonus falls on the full moon week. EXP list: "Best choice" only from 3% more Power (`BEST_FROM`, also Nap
  Island); with less than that the page starts with Growth Incense and, without it, says it's under a level. Incense
  chips "No incense" / "Growth Incense" in `.chips.fit`. Moon card text cut to one line, the rest in "How it works".
  % more Power wraps to its own line on small phones, as in Seeds.
- 2026-12-20 (v76): Pokédex design review (Luis, all 8). Missing species keep full-contrast text: only the sprite is
  pale, with a dashed border. Variant names split ("Vulpix" / "Alolan"). "All / I have / Missing" chips replace the
  "Only the ones I have" checkbox (Missing is new). Opened species in `.dex-open` with "Compare these N" as a btn
  quiet. "25 of 255 species found" + "N Pokémon in your Box"; one-line `.dex-switch` (icons hidden under 360 px).
  "Main Skill" in the filter, "Nothing matches "x"." with a clear button, 44 px Clear filters. Empty Pokédex uses the
  card pattern of Compare and Nap Island.
- 2026-12-20 (v77): Home leftovers from the v67 review. The game link left the header (an unlabelled controller
  that only exists on phones, so it seemed to disappear on computers) and is now a labelled `.btn quiet` under the
  Dream Team button: "Open Pokémon Sleep" on Android, "Pokémon Sleep in the App Store" on iPhone, nothing on computers.
  Header has two buttons, so the logo no longer touches them at 320 px. Home from 1100 px is `.home-page`: 1040 px,
  week and strongest left, to-do right, fits in one 800 px screen. Unused `.home-tile` CSS removed.
- 2026-12-20 (v78): Box Options menu review (Luis, all 7). Grouped under small titles (`.menu-label`): Your Box, PC scanner,
  Google sync. Signed out, "Sync with Google" is the first, highlighted row (`.menu-main`); signed in, "Synced as" shows
  the account's email (`.menu-who`, wraps). "Delete the cloud copy" is red and asks inside the menu (`.menu-confirm`,
  `.btn.danger`, Cancel focused) instead of the browser's dialog. Focus ring drawn inside the rows so it isn't cut off;
  Options has `aria-haspopup`; the sound button says "Sounds on/off" in a toast.
- 2026-12-20 (v79): Scanner review (Luis, all 6). Scans tell shinies by color (`shinylook.js`, tested): the small picture's
  circle on the 1080-wide page (x 134, y 230, r 56) gives 12 hue steps of clearly colored pixels, compared (smoothed by
  neighbours, cosine) with PokéAPI's HOME normal and shiny pictures of that species, fetched in the browser. Shiny when
  0.15 closer to the shiny one; null when grey, offline or the shiny looks alike. On 152 real screenshots: 12 of 18
  shinies found, none wrong. Phone scans average up to 6 readings (`colors`); the PC scanner page measures its frame and
  serves shinylook.js; an owned one gets "Shiny: no → yes" (ticked, `isShiny` in the import). Scan cards use `.card`,
  `.btn`, `.check` (`.scan-card`, `.scan-pics` with the app's picture beside the recording's); the scan bar has a check icon.
- 2026-12-20 (v80): Sign-in review (Luis, all 7). The first-sign-in choice says what each option removes
  (`Sync.choiceLosses`, tested) and shows "Synced: N Pokémon here and in your account" with Undo, which puts both
  sides back (device from its copy, account by diff) and asks again. An account not in `allowed` gets a warn Notice
  with its email, "Try another account" and "Not now" instead of a 5-second toast. Home's button says "Sign in with
  Google" (then "Signing in…", disabled) with "Brings your Box from another device. For invited players." The Box's
  sync status has its own line; Notice takes an `icon` (cloud for sync); first upload or download also says "Synced".
- 2026-12-20 (v81): Web review (Luis, all 9), to open the site to other players. Board hidden unless signed in or
  weeks are logged, and player names left the code (`EMPTY_BOARD.players` is empty; `cleanBoard` accepts that, tested).
  Menu and Home shortcuts are real links, each screen sets the tab title, and link previews have a description and
  `og-image.jpg`. On a computer: sidebar "More" group (Compare, Seeds & Mints, Nap Island, Events, Board) that lights
  up on its own; Box tools and filters sized to their text; Dream Team form max 680 px; Compare picker wide; Add puts
  the PC scanner first and side by side with recordings. Skip link and menu before the content; the drawing dims on
  card-heavy screens. Leftover: src/main.jsx (old Vite scaffold) still has the names.
- 2026-12-20 (v82): Privacy page (`privacy.html`, cached offline, follows the saved theme): what stays on the device,
  what sync keeps in Firebase (email, name, uid, Box, week, Board name/power/results, push address), how to delete
  each, third-party hosts, children, fan notice, changes. Contact is a GitHub issue, no personal email. Linked from
  Home's credits, the Home sign-in hint, the Box Options menu foot and the desktop sidebar foot ("Unofficial fan app").
  If sync or the data kept changes, update privacy.html and its date.
- 2026-12-20 (v83): Delete the cloud copy also takes you off the shared Board (Luis). cloud.js `forgetOnBoard` runs
  first: deletes the push address, your posted/scores docs in every week, and rewrites boards/main without you via
  `Sync.removePlayer` (name, wins, scores, shinies, base counts; a week you won goes to the next best; tested). The
  device's Board drops you too and forgets its link. firestore.rules gains `allow delete` on your own posted/scores
  docs: paste it in Firebase before this version is live, or deleting fails safely with "Couldn't delete it".
- 2026-12-20 (v84): On a computer the background drawing fills the screen (Luis): the whole portrait drawing stays sharp
  on the right, fading in from its own left edge, and a blurred copy (`body::after`, cover) fills the rest. Busy screens
  dim both layers. Phones unchanged.
- 2026-12-21 (v85): The Board week ends Sunday at 11:59 p.m. (it used to stay open until Monday noon). `postingWeek`
  no longer shifts 12 hours and `revealAt` is the Monday after at 0:00; the Sunday reminder says it closes tonight. Berries
  are PokeAPI's Dream World item art again (`berryUrl`), much closer to the game than our drawings (Rawst, Figy, Persim,
  Chesto, Cheri, Mago, Wiki, Leppa had the wrong shapes); `DishArt.berry` stays as the fallback when it can't load.
- 2026-12-21 (v86): The Board reminder is nightly (cron `0 1 * * *`, 9 p.m. UTC-4) instead of Wed/Fri/Sun. It says who is
  winning and your place (ties named; "you haven't posted yet" if you have no number), then asks whether you updated
  today (not asked if you did); Sunday's is the last call before 11:59 p.m. Everyone with it on gets it, updated or not.
- 2026-12-21 (reminder test): The reminder's `test_to` sends that person tonight's real message right away, instead of a fixed test text.
- 2026-12-23 (v87): The Board shows the gap between players under each name ("1,198,918 behind Ana"), in This week and Last
  week: the distance to the next number up (`Sync.gapAbove`, tested), so the leader has none and ties name everyone tied.
- 2026-12-23 (v88): Sync can't empty a Box (from a code review). Deleting the cloud copy checks the sign-in and the server
  first, then marks `settings/week` with `deleted`, so other devices keep their Box and stop syncing; an account going from
  several Pokémon to none counts the same (`accountEmptied`). `pks_cloud` only remembers what the server confirmed, an empty
  answer from the cache is ignored, and a week that couldn't be read isn't overwritten. Reminder: GitHub ran the 9 p.m. cron
  at about 3 a.m., so there are five earlier starts; one waits for 9 p.m. and notes the day in `boards/main/jobs/reminder`.
- 2026-12-23 (v89): The rest of the sync and Board review. Weeks run on UTC-4 on every device; `insertWeek` keeps them by date;
  weeks typed by hand get their Monday from the label (`typedMonday`), so they aren't closed twice; removed weeks are
  remembered (`removed` in the Board); a week closes only with the server's numbers, and up to two months of unopened weeks
  are recorded. Coming back to the Board adds only what was logged meanwhile (`catchUp`, `pks_board_known`); a shared Board
  that can't be read is never written over. Reminders: `push/{uid}.tokens`, one per device, dropped on sign-out. Only
  `permission-denied` or a missing `allowed` document refuses someone. Rules: the Board needs a name, can't be deleted, and
  numbers are accepted only for the open week plus a day. To publish by hand in the Firebase console.
- 2026-12-23 (docs): Moving to Codex. AGENTS.md holds the agent instructions and CLAUDE.md points to it; the publishing,
  privacy and testing rules that lived outside the repo are now written there. The v89 firestore.rules are live.
- 2026-12-24 (v90): Pokédex replaced by What you're missing (Luis chose it from three options). The Pokédex only read the
  Box, so evolving or releasing someone made a species "missing" again, and pre-evolutions can't be assumed, since evolved
  Pokémon can also be found asleep. `coverage` in formulas.js rates each ingredient and berry by the best one in the Box
  against a really good one (Lv. 60, helpful nature, Ingredient Finder M or Berry Finding S): 50% is covered, and raising
  someone is suggested only for 25% more. Legendaries (list shared with dreamteam.js) and event forms aren't suggested.
  Shiny Dex became a Shiny filter in the Box. `#pokedex` links open the new screen.
- 2026-12-24 (v91): Added Snom, Frosmoth and the holiday Riolu by hand (`manual: true`; Neroli's Lab doesn't have them yet).
  Numbers from nitoyon/pokesleep-tool, equal to RaenonX's as copied by jpurplefox/sleepmon; game8.jp shows the same for Frosmoth.
  Serebii lists Soothing Cacao as Snom's first ingredient; the others all say Rousing Coffee, so that's what we use.
- 2026-12-24 (v92): Dream Team for events, and its numbers checked (Luis).
  - `plan()` gives several teams per dish (`teams`, each with `kinds`: yours, best, event, usual, other). The event team
    has at least two Pokémon with its bonus. The worker answers twice: best teams first, then the others.
  - An event's bonus is a list of rules in events.js (who: types, species, specialties; what: ingredients, skill,
    skillLevels, berry, carry; plus pot, dish, mealEnergy, favorite, islands). A new event is only a new entry there.
    Holiday 2026 only counts on Greengrass (normal and Expert), as the official page says. New Year 2027 added.
  - Every main skill is counted except Versatile. Extra Tasty adds up until it triggers. Against Neroli's Lab's simulator (d3753f1),
    300 random teams, average error: activations 8% to 2%, berries 9% to 2%, ingredients 3.3% to 1.5%, skills 11% to 2.3%.
  - Home: the Board goes first and Dream Team second, because the competition is what they use most.
- 2026-12-24 (v93): Dream Team looks for the most strength a day first, because the Board is won with Drowsy Power and that
  grows with Snorlax's strength. It replaces the dish-first search of 2026-12-06 as the default; "Biggest dish" keeps it.
  - `week.goal` is "strength" (default) or "dish". Strength = berries + skills + dishes, at the player's recipe levels and with
    the event's dish bonus and Extra Tasty. `menu`: the recipe that adds the most, then others with what's left, up to five in
    a week and each at least once; on Sunday, three whole meals. The total counts on cooking that menu, so the screen shows it.
  - Recipe levels aren't guessed any more: `week.recipeLevel` is the usual one and `week.recipeLevels[dish]` a dish's own. Until
    one is set it's Lv. 30, and the screen says so. Multipliers are Neroli's Lab's.
  - For strength, a legendary doesn't need a favorite berry; one legendary per team still applies unless it's turned off.
  - The area bonus isn't asked for: it multiplies berries, skills and dishes alike, so it doesn't change which team wins.
  - Checked with Neroli's Lab's simulator (d3753f1) on a 500-Pokémon Box, 18 weeks (six islands, three dish types) at recipe
    Lv. 30, 45 and 60: a team's total is 1% off on average and 5% at most, and the first team gives a median 24% more
    strength than v92's first one (1% to 75%). Searching the whole Box from random teams never found a stronger one.
- 2026-12-24 (v94): Board pace (Luis). `scores/{uid}` keeps `days`, the last number of each day (UTC-4), merged on each post;
  firestore.rules already allow it. Pace is the number divided by its day of the week, since Drowsy Power starts from nothing
  on Monday. `Sync.chase` gives what someone must add a day to end ahead of whoever would finish highest at their own pace.
  A device still on v93 overwrites `days` when it posts; the pace then uses the post's time. History isn't changed.
- 2026-12-24 (v95): Nobody's Board entry is written over (Luis). The Board is one text and each device sent all of its own,
  so a change made offline, or two at the same moment, erased what someone else had logged; both reproduced with two browsers
  against the emulator. Now `Cloud.changeBoard` is a transaction: `Sync.mergeChanges` puts only what changed here on top of
  what the server has then. `pks_board_base` is the last Board both agreed on (it replaces `pks_board_known`, still read
  once). Offline changes wait in the app, not in Firestore's queue. If two people change the same week, the first to arrive
  stays. A device still on v94 can overwrite until it updates.
- 2026-12-24 (v96): Events in a data file (Luis). The list moved from events.js to `events.json`, which the app reads when it opens
  and when it comes back after an hour, so a new event reaches everyone without a new version. `readEvents` leaves out an event
  that can't be read, and doesn't count a bonus with anything this version doesn't know (its notes still show). Offline it
  uses the last file it got. A new kind of bonus still needs code in events.js and dreamteam.js.
- 2026-12-24 (v97): The week's island and dish are chosen once (Luis). The group plays the same ones, so what the Board says goes
  into each Dream Team, once per change (`Sync.fromBoard`, `fromBoard` in `pks_week_v1`): an island someone picks for
  themselves stays until the Board changes, and Dream Team says what the Board has. Choosing them in Dream Team fills in the
  Board only where it's empty, in a transaction (`Cloud.fillWeekInfo`), so trying another island never changes the group's.
  Favorite berries, pot and Expert bonus are still each person's. On the first opening a week already filled in stays as it is.
- 2026-12-27 (v98): Shiny Log from the Box, and Snorlax's rank on the Board (Luis).
  - A shiny added, scanned or marked in the Box goes into its owner's log with today's date (UTC-4). The entry's id is
    `shiny_box_` + the Pokémon's id, so two devices log it once and evolving it changes nothing. More than three at once in a
    scan is someone filling in their Box: those, and the ones already there, are offered in the Shiny Log and go in without a
    date (`Sync.shiniesToLog`, `logShinies`); a shiny typed by hand counts for one of the same line. Ones left out or removed
    stay in the Board's `removed`, so they don't come back. Entries can now be removed and get a date. Releasing a Pokémon
    doesn't take it out of the log.
  - Rank: `islands[].ranks` in gameData.json, the strength each of the 35 ranks starts at, from nitoyon/pokesleep-tool; all
    nine islands equal Bulbapedia's table (2026-12-27). Serebii has other numbers for Lapis Lakeside. `Sync.rankOf` turns the
    posted number and the week's island into it, so nothing new is stored. It supposes the number is Snorlax's strength.
- 2026-12-27 (v99): Who to raise, by what it adds to the Dream Team (Luis: it should help win the Board). `DreamTeam.raises` takes one
  more step on every Pokémon (`Formulas.nextSteps`: candies to the next unlock, a Main or Sub Skill Seed, a mint), puts each
  in the strongest team and searches again for the ones it shows. Candies go by strength per candy; under 1% of the team's
  strength isn't shown, since the estimate's own error is about that. `raisesElsewhere` counts on how many of the other
  islands with fixed berries the step also adds 1%: most only help on one, and candies can't be taken back.
  - Checked against the whole search with the Pokémon changed: 785 of 789 steps equal on made-up Boxes. Against Neroli's Lab's
    simulator, steps of 3% or more come out within 1.3 points of the team's strength.
  - Home's To do this week uses it for candies and seeds once a week is chosen (kept in `pks_raise_v1` on the device); without
    one it goes by Power as before, like Seeds & Mints. Evolving isn't counted: the candies it takes aren't in our data.
  - Candy Boost (Luis asked for it before publishing): the same list with `week.boost` {exp, shards, perDay, days}. Official news:
    the full one is x2 EXP, x5 Dream Shards, 500 candies a day (Holiday 2026); the mini x2, x4, 50 a day (Meal Prep Week Vol. 1).
    `SleepEvents.candyBoost` takes the event's own numbers and days left; `BOOSTS` is for planning without one. Every unlock its
    candies reach is tried, or the last level when none is in reach, and it goes by strength per shard: a boost saves candies but
    costs 2 to 2.5 times the shards.
  - The whole Box, with filters (Luis: five were too few, and strength isn't the only reason to raise someone). Every candy step of 1%
    or more is shown, usually 6 to 8 of them. The rest are ordered by Power at Lv. 60 (`Formulas.raiseOrder`), who ends up
    worth the candies, since Power per candy would put every Lv. 5 first. The list shows a first answer while the longer search runs.
  - The guide said a Good Sleep Day could change the Board's pace. It doesn't: players post Snorlax's strength.
- 2026-12-27 (v100): A finished season gets a recap on the Board (`Sync.seasonRecap`): the champion, how far ahead and since when, and
  each player's best streak, island and month, and shinies with a date. It shows by itself until the new season has a week, then under
  the season's year. It's worked out from the Board each time, so a late number or a corrected week changes it; nothing new is saved.
  - The best week needs a number in most of the season's weeks. The weeks kept before v89 only have a winner, so 2024 to 2026 show
    the best month instead of calling the best of two weeks the best of the year.
  - Top Drowsy Power only read numbers typed by hand (`winnerRP`), not the ones posted (`scores`). `Sync.weekPower` reads both.
- 2026-12-27 (v101): By Sunday, on the Board: the number and rank someone would reach (`Sync.weekEnd`), at their pace and with this
  week's strongest team from now on. The team's strength a day is Who to raise's `total`, so nothing is worked out twice.
  - It needs the area bonus, which multiplies berries, dishes and strength skills (game8.jp/pokemonsleep/587171 and pokesleep-tool's
    `fieldBonus`). It grows 5% a week and nothing in our data gives it, so it's typed once per island, kept in the week
    (`areaBonus`), and syncs with it. Only the player's own devices see it.
  - Sunday's double pot isn't counted, so the team's number is on the low side.
- 2026-12-27: GitHub runs the tests on every pull request and on main. It also fails when the
  app's files change without a new `CACHE_NAME`, which would leave phones on the old version. Nothing in the app changes.
- 2026-12-27 (v102): The Box's arrows left the last Pokémon's stats under the next one's: `PokemonStats` and `LevelUp` were siblings
  with the same `key`, so React kept the old ones. The key is now on the block that holds both.
- 2026-12-27 (v103): Three things for the long run, asked for together: Island plan, what they can pay, and Who can go.
  - **Island plan** (`DreamTeam.islandPlan`): the strongest team on each island whose favorites don't change, averaged over the
    three kinds of dish, and what each Pokémon would add once evolved (every branch) and at Lv. 60. Of two in a line, which spend the
    same candies, only the cheaper is offered unless it does much less. `Formulas.evolved` is the evolved Pokémon: +1 main skill level
    and +5 Carry Limit per evolution (checked against a real Box), without the speed its sleep ribbon gave it. Missing uses it too.
  - Evolution candies follow Bulbapedia's "Candy (Sleep)" rules, checked against RankedBoost's list; Neroli's Lab doesn't have them.
    A new species whose first evolution isn't 40 candies has to be added to `EVOLVE_CANDY` by hand, and its item to `EVOLVE_NEEDS`.
  - **What I can pay**, in Who to raise: Dream Shards and candies by line, typed and kept in the week (`have`).
  - **Who can go** (`Formulas.canGo`): the better one is of the same line, at least the same level and as evolved, with at least the same
    Power, specialty and team sub skills, and within 20% in the rest. The strict version (better in every single thing) found nobody,
    since whoever finds more ingredients finds fewer berries. There were no favorites in the app, so Keep marks them (`keep`, in the week).
    It waits for Island plan so nobody on a strongest team, or worth building, is ever listed. Nothing is removed from there.
- 2026-12-27 (v104): A visual refresh, asked for as "make visuals look better". The numbers and what each screen does are the same.
  - The drawings were a faint layer behind every screen, which greyed the page and showed through the cards. They're now in full color
    at the top of Home (`.hero`), with the week, island and dish; the other screens have a clean page and solid cards.
  - The Board is a race (`Race`): place, number, rank and a bar beside the first one's. On the Board it goes before the form, since
    seeing who's ahead is why people open it; the number to post still shows without scrolling on a phone with three players.
  - Choices of two to four use one switch (`.chips.seg`), so filters and tabs no longer look like buttons.
  - Dream Team shows where a team's strength comes from as a bar (`TeamStrength`) instead of a sentence.
- 2026-12-27 (v105): First stage of a review of every screen, pop-up and color: what got in the way.
  - Removing a Pokémon asks across the whole bottom bar, with Cancel; before, "Sure?" was cut off on narrow phones.
  - Edit many at once is a card for each Pokémon under 1360 px, and a table above. The table hid the second digit of the level.
  - Expert Mode's berries open as wide as the form. Compare says each Pokémon's level, and its RP if that's the same too.
  - Messages show above the tab bar instead of over the title, red when something failed. Tick boxes are our own, so they aren't
    white squares at night. Bringing in a copy asks in the app's own window (`Ask`), and can now be canceled.
  - Second stage, the shared pieces: gold icons were under 3:1 by day (`--gold-icon`), dark Pokémon got lost at night
    (`--behind-mon`), and the pills and coral are calmer at night. The magnifier is a line, since a small filled one looked like a dot.
  - Every notice uses `.btn`. Of the ones that aren't a problem only the most important shows, so they don't push the screen down.
  - The splash shows the sleeping drawing, as its words say. `splash.jpg` stays in the repo but the app no longer loads it (300 KB less).
  - Third stage, Dream Team: on a phone the team comes right after the list of teams, before Who to raise, which was several screens long.
    Who to raise shows the cost and the gain (`.raise`); the rest opens with a tap. The species shows only next to a nickname.
  - Fourth stage, every other screen: names are never split in the middle (Home, Box forms on their own line), Who can go makes the one
    leaving the big one and has its buttons inside, lists always say the name and then the level (`NameLv`), choices of one use
    `.chips.seg`, and on a computer every screen starts at the same left edge. The sheet keeps the game's order, level first.
  - Fifth stage, polish: one ring on a field in use, 44 px in the sidebar and the sheet's arrows, dates written the same way,
    and Events no longer says Dream Team counts a bonus on an island where it doesn't.
- 2026-12-27 (v106): Christmas and New Year drawings, sent by the owner: awake (`holiday-day.jpg`) and asleep (`holiday-night.jpg`) at the
  top of Home, and the workshop (`holiday-splash.jpg`) on the splash, whole so its New Year sign can be read. The splash's words changed,
  since nobody sleeps in it. The usual drawings stay in the repo: to go back, use `bg-day.jpg` and `bg-night.jpg` again in index.html,
  app.jsx and sw.js, and the `.hero` positions they had in v105 (moved so Snorlax's hat isn't cut).
- 2026-12-28 (v107): The Board week closes Monday at 4 a.m. (UTC-4), when the game's day ends, instead of Sunday at midnight, which
  shut before the last number of the night. `Sync.boardDay` moves a number posted before 4 a.m. to the day before, all week;
  `groupDay` is still the calendar day (the Shiny Log's dates). firestore.rules didn't change: it takes a week's numbers until
  Tuesday at 0:00. A device still on v106 writes the week at midnight, and it's rewritten when the last numbers come in.
- 2026-12-28 (v108): Where to go, on each event's card (Luis): the island for the event, for the Board and for variety (`SleepEvents.whereToGo`).
  - events.json has a new optional field, `appear`: who shows up more on each island, from the official news. It has to be typed with
    each new event; without it only the Board's island is named. New Year 2027's lists were checked against Pokémon GO Hub's.
  - `DreamTeam.eventIslands` is Island plan's strength with the event's bonus. "For the event" is the most event Pokémon among the islands
    within 10% of the strongest (`NEAR`), our own limit: under that, going there costs too much on the Board.
  - Area bonuses count only once every island has one typed: with some missing, those islands would look weaker than they are.
- 2026-12-28 (v109): Where to go on Home too (Luis), in short and before Dream Team; the whole list stays in Events. `SleepEvents.eventToPlan`
  picks the event: the one that is on, the next one from the day before it starts, or with none on, the next within a week.
- 2026-12-28 (v110): One legendary per team is always on (Luis): with the switch off, Where to go put Darkrai with Latias and Latios, a team the
  game doesn't allow. It's the game's rule (official news of Latias: one Special Pokémon per team, and only Latias and Latios may go
  together), so the switch is gone and a saved `oneLegendary` is ignored. Of kept Pokémon that can't go together, the last one chosen stays.
- 2026-12-28 (v111): Each player's island and area bonus on the Board (Luis): the group isn't always on the same island, and the highest
  number wins wherever it was made. They live in the week's own document, `places.{uid}` = {name, island, bonus}, so nobody has to have
  posted first and firestore.rules didn't change. Ranks use each one's island (`Sync.placeOf`); without one there's no rank.
  - The week's shared `island` isn't written any more, nor put into everyone's Dream Team: each takes their own. The dish is still shared.
  - A finished week goes into History with the winner's island (none if a tie was on different ones). Weeks from before keep theirs.
  - Fair score (Luis): the number divided by 1 + the area bonus (`Sync.fairScores`), beside the real one, which still decides the week. The
    bonus multiplies everything a team adds (see v101), but it can grow during the week, so it's an estimate.
- 2026-12-28 (v112): "I did it" and "Keep it?", asked for together. Changing only the level left the frequency, carry limit, skill
  and RP as they were. `Formulas.done` works out what a level, an evolution, a seed or a mint changes, RP included (the production
  formula gives the game's RP within 0.1% for 95% of a real Box, 2.7% off at most). The buttons are on a Pokémon's page and in Who to
  raise; the candies and Dream Shards typed go down with them, and Undo gives both back. Growing by sleeping has its own button,
  since it costs nothing.
- `Formulas.newcomer` compares a new Pokémon with its line at Lv. 60 and by the rule of Who can go; `DreamTeam.newcomers` says what it
  adds to the best team of each island, as it is and raised. Less than 1% isn't mentioned, and over 30 new ones at once get no answer
  (that's filling in a Box). Shinies, legendaries and event forms are never told to go for being weak.
- Candies are kept under the game's own name for them: Pichu's are Pikachu Candies, and regional forms share their species' (Bulbapedia
  and WikiDex, "Candy (Sleep)"). `openWeek` moves what was typed under the old names. Lines for Who can go still split regional forms.
- 2026-12-28 (v113): Board news, for everyone with the notifications on: someone passed you, and on Monday who won the week
  (`scripts/board-news.cjs`, workflow board-news.yml). No new switch: the Board's "Remind me to update" is now "Board notifications".
  - Only 7 a.m. to 9 p.m. UTC-4, and at most one "passed you" a day each. The first run after publishing only takes note of the numbers.
  - It isn't instant: GitHub starts scheduled runs late, up to hours. It's asked for three times an hour, and the nightly reminder looks
    every 5 minutes while it waits for 9 p.m. Instant would need Firebase's Cloud Functions, on its paid plan.
  - What was last seen is in `boards/main/jobs/news`, written before sending and only if nobody else wrote it, so two runs don't send
    twice. firestore.rules is the same. What both scripts share is in `scripts/board-push.cjs`; GitHub's logs are public, so it no longer
    prints names there.
- 2026-12-28 (v113): Each day the Board shows "By Sunday", that day's estimate for the strongest team is kept with the person's week
  (`estimates`, 60 days), to compare it later with the numbers they posted and correct it. Nothing uses it yet.
- 2026-12-28: Screen tests (`npm run test:screens`, Playwright): every screen in four sizes, signed out and in, and the main
  things people do, with made-up Pokémon. GitHub runs them on every pull request.
- 2026-12-28 (v114): Filters like the game's own search (Luis, with captures of it), one window for the Box and Who to raise: types, specialty,
  shiny, berries, ingredients, Main Skill and Sub Skills. Same order and rules as the game: any within a group, all between groups, with
  the two switches (all of them, only unlocked) for ingredients and Sub Skills. What nobody in the Box has is faded and keeps its place.
  - Berries, Ingredients, Skills and Shiny stay in sight as one-tap chips; "All" is gone, tapping one again turns it off.
  - The type pictures are Phosphor's (the dragon is ours), not the game's. The phone's Back button closes the window without changes.
- 2026-12-28 (v115): Five visual changes Luis approved together, all drawings instead of words:
  - Dream Team: each member's berries, ingredients and main skill are a drawing with its number (`Brings`; `finds` and `does` from dreamteam.js).
    The sentences are under Details. The heart marks a favorite berry.
  - Every island has its own scene (`DishArt.island`, `IslandPicture`), ours, wherever its name was: Home, Events, Island plan, Dream Team, Board.
    Expert Mode is the same one with a gold star.
  - Events: what an event gives is a drawing and a number each. What changes a team comes from its `bonus` (`SleepEvents.bonusParts`); the rest from
    a new optional field in events.json, `extras`, typed with each new event. `notes` keeps everything in full, folded. Where to go is folded
    for events that start later than tomorrow, with its islands' pictures in sight.
  - Box: each one's specialty as a color with its drawing, and its berry. The quick filters have the same drawings, so they explain them.
  - Mondays, Home and the Board open with who won the week (`Champion`), until the game's day ends at 4 a.m. On Tuesday only a crown is left,
    in Last week. Home listens to last week's numbers only on Mondays.
- 2026-12-28 (v116): Dishes (Luis): every dish in the game with the best team for it from the Box, by kind and by how often it can be made. Dream
  Team's "Biggest dish" only offers the few biggest ones of the week. `DreamTeam.dishTeams` uses the same search, so both give a dish the
  same team, with the week set in Dream Team (island, pot, ticket, events, who was left out), Monday to Saturday. A dish that doesn't fit
  or lacks an ingredient still shows who gets closest. Nothing new is saved: the teams are kept only while the app is open.
- 2026-12-28 (v117): The Shiny Log folds each player's list (Luis: it got too long). Everyone's starts closed, one's own too; the name,
  the latest three and the count stay in sight.
- 2026-12-28 (v118): Dishes show the game's own pictures (Luis chose them over our drawings, knowing there's no license for them and that
  the owners could ask to take them down). They load from Neroli's Lab's public files at a fixed commit (`DishArt.pictureUrl`), like the
  Pokémon and berries do from PokéAPI, so no game art is in this repo. A new recipe needs that commit moved forward. If one can't load, our
  drawing stands in, and those were all done again (`LOOKS` and `PIECES` in dishart.js): outlined, with the food as it's served. A bit
  bigger in Dishes and Dream Team. Ingredients stay ours.
- 2026-12-28 (v119): Seven things that confused with a real Box. Island plan sorts by the number it shows, area bonus included. Where to go
  says in sight that the area bonuses aren't counted until all are typed. No pace from Monday's number alone (`Sync.hasPace`): it made the
  week look lost. The Board opens on the last season with weeks until the new one has its first. The Box counts what the filters leave.
  What you're missing says who has it covered before who could do better. An event's Drowsy Power is told apart from the Board's number,
  which is Snorlax's strength.
- 2026-12-29 (v120): First batch of the design review of v119. **One strength per island**: how strong your best team is there on average of
  curries, salads and desserts, with this week's events, times your area bonus once typed (`useEventIslands`), the same on Home, Events and
  Island plan. Dream Team and the Board keep this week's own dish, now times the area bonus too, and each says which one it is. Tapping
  any of them shows its parts (berries, skills, dishes, the event, the area bonus), rounded so they add up. No formula changed:
  `eventIslands`, `raises` and `describe` only also return the parts. Greengrass Isle and Expert Mode aren't in Island plan, so their area
  bonus is typed in Dream Team. No island is called the best for the Board while an area bonus is missing (`whereToGo(..., fair)`), and
  Island plan has a column without the bonus and one with it. A mint is asked about before it's applied (`MintAsk`). **New look**: one color, one meaning. Pink to tap, green only
  for better than before, gold for winning and shiny, red only on the button that confirms a removal (Luis's change: his palette had pink and
  red too close, so the buttons that start one are grey with an icon and a verb). Section bars, coral frames and label pills went away.
- 2026-12-29 (v120): The rest of the design review, screen by screen; only the formulas' parts were left alone and every answer is the same as in
  v119 (201 compared). **Moving around**: the phone's bar is Home, Box, Add, Dream Team, Board, with the rest in More; Settings is a screen
  (copies, notifications, theme, sounds, sync; deleting goes last). **Dream Team** starts with the team; **Home** with your place and what
  to do. **Board**: posting first, a chart of the week, points and weeks won apart, and "final" only once the year is over.
  **Seeds & Mints** puts first who adds the most to this week's team, as Home does. **Missing** calls it covered from 70% (`COVERED_FROM`,
  only for the screen; `coverage` is the same). **Who can go** opens Compare at "Now", the measure that put them there.
- 2026-12-29 (v120): **Match Point** (`matchpoint.js`), a first version for the owner alone: from everyone's pace and past weeks it plays the
  rest of the week 4,000 times and says Favorite, Even or Uphill, never a percentage, with what would help most, not spending anything
  included. It shows only on devices that opened `#matchpoint`, and keeps each week's first answer there to see how often it's right.
  Percentages wait until about eight weeks have closed.
- 2026-12-29 (v120): **Spanish** (`spanish.js`, `spanish.txt`), off unless turned on in Settings. The code stays in English and what React puts
  on the screen is looked up in the list; what isn't there shows in English. Chosen over keys in the code because it touches none of the
  screens, so either can change without the other. Calendar files, notifications and the privacy page are still only in English.
- 2026-12-29 (v121): Nap Island recommends who they'll use (Luis: it said to send one nobody plays). It ranked the whole Box by Power gained
  in a week, so low levels, a level or two from an unlock, always won, and those near Lv. 50, who need more than a week for a level, never
  showed. Now only those on the strongest team of some island with most kinds of dish (`DreamTeam.napPicks`), or who'd get on one at a level
  within 8 weeks of naps, ordered by the strength it adds over all islands; a goal further than a week counts for the part of the way
  covered (`Formulas.napOrder`). Who's on this week's team goes last, folded: nobody can be on both. Home uses the same list. Under five
  Pokémon there are no teams, so it's still Power. Apart (Luis), **Early investments**: who can still evolve or is under Lv. 30
  (`Formulas.isEarly`), first those Island plan would build, by what they'd add, then the rest by Power at Lv. 60 as the best they
  become (`futureOrder`). The Box's filters work on both lists; who matches without being on a team shows under them.
- 2026-12-29 (v122): Lavender instead of pink for what you tap and what's chosen (Luis: the pink no longer pleases; chosen from three samples).
  Purple by day, lavender at night. The Board chart's other lines changed too: its violet and blue were hard to tell from the new color.
- 2026-12-29 (v123): The splash waits for a tap instead of leaving by itself after 0.9 s (Luis), with his new drawing (`holiday-friends.jpg`)
  by day and at night. On a phone it keeps its whole width, so nobody in it is cut. `holiday-splash.jpg` stays in the repo, no longer loaded.
- 2026-12-30 (v124): What Snorlax wants to eat is each player's own (`places.{uid}.dishType`). The week had one `dishType` for the group, and
  every change went into everyone's Dream Team, so nobody's stayed (Luis). The old field isn't read for the week being played,
  since it can't say whose it was: everyone chooses once. The Board shows each player's; History keeps the winner's.
- 2026-12-30 (v125): Home's picture shows the island's drawing and the icon of the kind of dish beside their names (Luis), the same ones as the Board.
- 2026-12-30 (v126): The kind of dish shows the game's own picture (Mixed Curry, Mixed Salad, Mixed Juice) on Home and the Board instead of a
  generic icon (Luis), from the same place as the dishes' pictures (v118). The icon stands in when it can't load.
- 2026-12-30 (v127): On the Board and Home's Board each player is a Pokémon (owner's idea and drawings: Drowzee, Indeedee and Whismur, in
  `player-faces.webp`): happy in first, sad in last, neutral in between, and celebrating for who won last week, instead of the cup.
  The crown over first is ours (`DishArt.crown`), and the place stays as a small number on the corner. Nobody is sad in second, so with
  someone yet to post there's no last. Who has no drawing keeps the medal, and the cup if they win.
- 2026-12-31 (v128): The owner's nine drawings (`menu-art.webp`, one for each screen that isn't in the phone's bar) take the place of the line icons in
  More and in Home's shortcuts, and top their own screens: a card with the title and the drawing coming out of it, which hops in once when the screen opens.
  The words inside two drawings ("Events", "Who can go") were taken off, because the title is right beside them and changes with the language. In More, My Box and
  App go last, side by side, so everything fits without scrolling. The computer's sidebar keeps its small icons, where a drawing can't be made out.
- 2026-12-31 (v129): The owner's palette, taken from the drawings: cream and cozy brown by day, two softer navies at night, and a pastel for each
  screen's card. The pastels stay as backgrounds, because on cream they reach 1.2 to 2.8 of contrast and text needs 4.5. What can be tapped is still
  lavender, and gain, gold and red keep their meaning. Text was measured on every screen, day and night, and the chart's lines checked for color blindness.
- 2026-12-31 (v130): The owner's drawings in both bars too (`bar-art.webp`): sounds, day and night, More, Home, Box, Add, Dream Team and Board, each with its
  day and night version. The day and night button shows how the app is now (Solrock or Lunatone), not what it changes to. With every screen drawn, the
  computer's menu and the Box's shortcuts use them as well.
- 2026-12-31 (v131): History has the players' Pokémon in each week's square and card, and a square opens the week over the screen instead of scrolling to its card
  (Luis): each one's final Drowsy Power, island and kind of dish. They're kept in the week as text (`places`, `Sync.weekPlaces`), because older versions drop
  any object they don't know when they save the shared Board. Weeks closed before this have only the winner's. The chart's points are the Pokémon too.
- 2026-12-31 (v132): A private photo of each Board week (`photos.js`, `users/{uid}/weeks/{monday}`), from season 2027 on: each Pokémon's level, main
  skill level and shiny, the team Dream Team suggests, and the island, berries, pot, ticket, events and daily estimates. All of it was written over every week,
  so a chart of the year couldn't have been drawn later. No screen for it yet, only a file in Settings. firestore.rules already allows it.
- 2026-12-31 (v133): Scan reads a Pokémon's Date Met when a recording or screenshot shows it (Luis), saved as `metOn` ("2024-07-20"). It's further
  down than the rest of the page, so it's looked for anywhere on a still screen that has the little card, which says whose it is (name, level
  and RP), and never asked for when missing. One whose rest wasn't recorded only gets the date, if it's in the Box. The label is white on a
  color and often isn't read, so a lone date on the page counts. Edit has it too, to fill in or correct. The PC scanner shares the rule.
- 2026-12-31 (v134): **This is my whole Box** in a recording scan (Luis: 527 here, 437 in the game). What no scan took leaves the Box
  (`ScanParse.leftOut`), after a list to untick, the total to compare with the game's, a question, and a copy in the downloads. A scan that
  isn't decided or complete keeps everyone it could be. One saved twice takes one scan, so its copy goes (`settleTwins`). More recordings add up.
- 2026-12-31 (v136): Scans tell shinies that barely change, like Quaxly, Combusken or Snom (Luis). The small picture is laid over the game's own
  one, normal and shiny (Neroli's Lab, `images/pokemon`, a fixed version), and only the parts whose color differs are looked at
  (`ShinyLook.compare`), after taking off the tint of a video or a night filter with the color of the empty circle. On made-up screens of all
  255 species that have a shiny picture, as a compressed video shows them, it told 254 shinies and every normal one; the old way, 138, with 10
  mistakes. The old way stays for when those pictures don't load or don't fit. An evolved one is compared as what it is now.
- 2026-12-31 (v139): A recording scan skipped Pokémon (Luis: 320 of 437). Two of the same species in a row are almost the same screen (0.4 of
  difference, and a new one needed 1.2), so only the first was read. Now the words of the little card count too (`cardMark`). It also looks more
  often while the screen moves, and reads one that passed too fast to look still if its numbers agree with each other (`glimpse`), since
  mid-swipe the card and the page can be of two. On a made-up video of 12 of one species at 0.4 to 1.2 s each: 12 found, before 6.
- 2026-12-31 (v138): The week's chart has each Pokémon only at the end of its line, one under another, and small dots on the days (Luis: a drawing on every
  point piled up with everyone almost level). On a phone the drawing stands for the name; on a computer both show.
- 2026-12-31 (v140): In Luis's whole Box, "Lv. 25 Name" was sometimes read as "Lv. 2" and "5 Name", and the same Pokémon was saved twice (7 of
  441). Such a level is now looked for among the ten it can be, by what fits its RP and frequency (`fixLevel`), and two reads with the same RP,
  nature and five sub skills are one Pokémon whatever level they say.
- 2027-01-01 (v141): Dream Team has a third part, **My team** (Luis: to put in the team they're using, whatever is recommended, change it and see an
  analysis of it). It's `week.mine`, so it syncs and stays from week to week; `DreamTeam.check` works it out as it is: its strength beside the
  strongest's, what it lacks, the changes of one that add the most and who to raise on it. Those on it count as used in Nap Island and Who can go.
  The recommended teams are easier to look at: each is one line to compare, before the details, and the five are short rows that open with a tap.
  Keeping or swapping on a recommended team is now **With your changes**, so "my team" is only one thing.
- 2026-12-29: Board news looks every 15 minutes. GitHub started 2 of about 65 scheduled runs on the first day, none by day, so each run now
  starts the next, after the 15-minute wait timer of the `board-wait` environment, which keeps no machine busy. Without the timer
  it stops with an error instead of running nonstop, and the schedule is only there to start it again.
- 2026-12-31 (v135): New Moon Day #21 in Events (Jan 7 to 9), from the official news. It has no team bonus, so Dream Team doesn't change;
  the new version is for its lines in `spanish.txt` and an event's dates, which mixed both languages ("jue, Jan 7 – Sat, 9 ene").
- 2026-12-31 (v137): Medals on the Board (Omar's idea): one for whoever leads each count, shiny and Box counts by type included, and milestones that don't
  depend on the others. Nobody could see anyone else's Box, so each app shares only its totals, never which Pokémon. They're in `boards/main/weeks/totals`,
  beside the weeks, because firestore.rules already lets the group read and write there, and because older versions of the app drop what they don't know when
  they save the Board's text. Shinies are counted from the Shiny Log, which was already shared. "Power" in the idea is counted as RP (2,000) and level (50).
- 2027-01-01 (v142): After a whole-Box scan, Pokémon that left and came back had new ids, so the Shiny Log offered shinies it already had and they were
  logged twice. The log is now compared with the Box one Pokémon at a time (`matchLog`): by id, then by a mark kept in each entry (nature and the
  five sub skills, hashed), then by species, each entry standing for only one. So several shinies of one species stay several (the owner has some).
  RP isn't in the mark because it changes with the level; it tells when the Box itself holds the same one twice. Nothing leaves the log
  without the player's tap, since it can also be a shiny they sent away. Several can be dated or removed at once.
  Also fixed: on a slow device "Who to raise" could vanish from Dream Team until the app was reopened, because a search stopped while its file was
  still loading reported an error, and that was kept as the answer (`stopWorker`).
- 2027-01-01 (v144): v143 taken back the same night (Luis). It showed the week's shinies on the Board and in History, read from the Shiny Log by date, but many
  entries carry the day they were logged and not the day they were found, so far too many showed up as this week's. The app is as in v142. The dates have to be
  right before it comes back; the code is in PR 128.
- 2027-01-01 (v145): The shinies of the week are back (v143), read from the Shiny Log by date (`weekShinies`) and not copied into the closed week, so a corrected date
  corrects its week. Only with a date that can be trusted: one from the Box dated since v98 is asked about once (`unsureShinies`), each player answers for
  their own, and the ones not found that day stay without a date. A new one asks if it was found today, unless Scan read its Date Met. Phones on an older
  version still log the day by themselves, and those are asked about too. Until 4 a.m. a shiny counts for the day before, like the numbers.
- 2027-01-02 (v146): A player said they got lost in the app. It opens on the Board (Luis), and only there: for who has one, Home is "My week", in Menu, so there
  aren't two starts. More was a button at the top with names only; now it's Menu, in the phone's bar where Home was, with a line saying what each screen is for. The
  Board's first part has just this week and the last one; the standings, seasons and stats joined History as Season. A link to a screen still opens that screen.
- 2027-01-02 (v147): The Board after an audit of Standings, what the group uses most (Luis approved all seven). The season's points are back on This week: one line on a phone
  (`SeasonStrip`), the whole card beside the week on a computer. Season is called Standings again and starts with the points; its weeks are folded, as the squares
  already open each one, and the players' medals are only in Medals. On a phone each player takes two lines and the rest opens with a tap (`RaceTap`), so three fit
  without scrolling. A number from an earlier day than the newest one says so (`Sync.olderNumbers`). The Board remembers its part until the app is opened again, and
  Back goes from any part to This week (`useBoardTab`). New chart of the season's points, week by week (`SeasonChart`, `Sync.pointsByWeek`). "Edit" on a week only removed
  it, so now it says Remove, with its two taps.
