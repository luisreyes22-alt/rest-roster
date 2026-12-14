# DrowsyCraft - user guide

A personal PWA to compare Pokemon Sleep helpers, keep a roster, and build the
best weekly team - built for a running Drowsy Power competition between two
players. Works offline once installed (Add to Home Screen).

## Add

Choose **Scan** to add many Pokemon at once, or **Enter manually** for one at a time. Scan reads
a screen recording (or screenshots) of their pages right on your phone: choose the video, check
what it found and save. On a Windows computer it can also read your phone live through Phone Link.

To enter one manually, type a species name and pick it from the
autocomplete - this fills in its main skill, base help frequency, and carry
limit automatically from real game data, so you only need to type what's
specific to *your* Pokemon: nickname, level, RP, nature, and subskills.

- **Species / Main Skill / Main Skill Level**: Main Skill is a dropdown of
  every valid skill in the game (auto-selected from the species, editable if
  it doesn't match what you see in-game) - no more typos from free-text
  entry. Main skill level matters a lot for scoring, since a level 1 Bulk Up
  and a level 6 Bulk Up are very different in practice.
- **Frequency**: auto-filled with the species' base value. Adjust it only if
  you've confirmed your specific Pokemon's actual timer differs.
- **Subskills**: level 10 and level 25 are required to save; 50/70/80 are
  optional and gray out with a lock icon if your Pokemon isn't high enough
  level yet.
- If the Save button is grayed out, a line below it tells you exactly what's
  missing (e.g. "Missing: nature, Lv.10 subskill").
- While entering several Pokemon in a row, a counter above the form tracks
  how many you've saved this session, with an **UNDO LAST** button in case
  you fat-fingered the last one.
- **Ingredients (optional)**: record which ingredient your Pokemon actually
  rolled at Lv.30 and Lv.60 (the dropdowns only offer that species' possible
  options, and lock below the unlock level). Leaving them as "unknown" is
  safe - the Team Builder then assumes any of the species' options - but
  filling them in makes dish matching precise.
- **Compare** vs **Save to roster**: Compare adds it to a temporary
  side-by-side list (cleared on refresh); Save to roster keeps it permanently
  in local storage.

## Compare

Opens with your roster: tap a species you own more than once to compare all its
copies, or search for any Pokemon. Use Add to bring in more. The menu above the species changes
their order (copies, Power, A to Z, Pokedex number) or groups them (region, specialty, type, sleep
type, main skill).

Shows every Pokemon you've added to the comparison list, ranked by power: the
berries, ingredients and main skill each really produces. Choose Now, or a level
to see who is the better long-term investment, and whether a mint would change it. Use this before deciding
which Pokemon to invest candy/subskill resources into - once you're done
comparing, either add the winner to your roster or clear the list.

## Roster

Your permanent collection. Each entry shows collapsed (sprite, name,
species, RP) - tap a row to expand it and see full stats, subskills, and the
edit/remove buttons.

- **Search**: filter by nickname or species as you type.
- **Sort**: power now, power at Lv. 60 (long-term potential), RP (high or low first), name (A-Z/Z-A),
  Pokédex number, level, or specialty.
- **Export**: downloads your whole roster as a `.json` file - useful as a
  backup, or to move your roster to another device/browser.
- **Scan** (Windows): connects to DrowsyCraft Scanner running on the same computer, so it
  compares against your current roster and sends scans here for you to approve. Connecting
  also backs your roster up to your private GitHub repo.
- **Import**: loads a `.json` file (your own export, or one shared by someone
  else) and merges it into your current roster. Pokemon with an ID already in
  your roster are only updated if you confirm, so importing twice is safe. Entries with data the
  game doesn't recognize (unknown species, skills, subskills, or ingredients,
  bad levels) are rejected, and the confirmation message tells you how many
  came in, were already owned, or were rejected and why.
- **Remove** asks for a second tap ("tap again to remove") before actually
  deleting - a stray touch can't wipe out a Pokemon anymore. Removing, importing and adding a
  scan also show **Undo** for 8 seconds.

### Keeping your roster safe

- **Copy reminder**: your roster is saved only on this device, so once you have 10 Pokemon,
  Roster offers to save a copy. It asks again every two weeks, only if something changed.
  Connecting the Windows scanner counts as a copy when its backup works.
- **If the saved roster can't be read**: the damaged data is kept, and DrowsyCraft offers to
  bring back the copy it makes on your device each day you use it.
- **If the device has no space left**: a warning tells you your changes aren't being saved and
  lets you save a copy.
- **If a screen fails**: you get a message with a way out instead of a blank page.
- **Two tabs open**: changes in one show up in the other.

## Pokedex

Every species in the game, with the ones you don't have dimmed. Tap one you own to see all your
copies. Group them by region, sleep type, type, specialty or number, and open **Filters** to narrow
by those plus ingredient, main skill and evolution.

**Shiny Dex** shows the same for your shiny Pokemon only.

## Dream Team

The biggest dishes you can cook this week, and the best team for each. Set the island (and its
favorite berries, on Greengrass), what Snorlax wants to eat and your pot size; they're remembered.
Choose Monday to Saturday or Sunday, when the pot is double.

Each dish shows how often that team can make it and which ingredient runs out first. A team is
picked to cook the dish daily first; then for favorite berries, skills and energy. A legendary
whose berry isn't a favorite only gets in if the alternative is much worse.

For each member you can keep it, swap it, leave it out, or see its details.

## Common workflows

**Just caught a new Pokemon?** Go to Add, type its species, fill in level and
nature from the game, set its subskills as you unlock them, save to roster.

**Deciding whether a new catch is worth investing in?** Add it, hit Compare
instead of Save, then add your current best of the same specialty and see
which one the recommendation banner favors.

**Planning this week's team?** Check the island and Snorlax's dish type in-game,
then set both in Dream Team.

## Session log

- **2026-12-06 (live scanner, mints, new game data)**: A scanner reads Pokemon from
  the phone mirrored in Windows Phone Link while you swipe (`npm run scan`, then
  http://localhost:5180), so roster updates no longer need screenshots or typing.
  Importing a file can now update Pokemon you already own, after asking first; fields
  the file doesn't include are kept. "Mint used" on a Pokemon cancels its nature's
  effect on scores. Game data refreshed to 253 species and 81 recipes.
- **2026-07-06 (scoring honesty + ingredients)**: Subskill lock state is now
  derived from the Pokemon's current level instead of frozen at save time,
  so leveling past 50/70/80 immediately counts those subskills. Imports are
  validated against real game data (bad entries rejected with reasons).
  Cards show the SCORE the lists sort by, and natures finally affect it
  (real multipliers from Neroli's Lab: +speed x1.1 / -speed x0.925, skill
  chance x1.2 / x0.8) - 107 of 154 roster scores shifted. New optional
  Lv.30/Lv.60 ingredient fields on the Add form make dish matching honest:
  a Pokemon only "covers" ingredients its level can actually produce.
  Removing a Pokemon now takes a confirming second tap. Under the hood, the
  app code moved from inline in index.html to app.jsx, and the roster
  build script is checked in at scripts/build-roster.cjs.
- **2026-07-06 (rebrand + Pokedex)**: The app is now called **DrowsyCraft**
  (was "Sleep Optimizer") - title, header, and PWA install name all updated.
  New Pokedex tab: your roster grouped by species, one tile per unique
  species sorted by dex number with an ownership count badge; tap a tile to
  expand all your copies of that species inline. Fixed 9 more misidentified
  Pokemon, all evolution-stage mix-ups (Goomba is a Quagsire, not Wooper;
  Blue, Cortés, and SsgssBeebs are Blastoise, not Wartortle; Dr.Wiggly-S is
  Wigglytuff; Kykio is Gardevoir, not Ralts; Hot Dog and David are Aggron,
  not Aron; Pippi BF is Clefable, not Clefairy).
- **2026-07-06 (usability pass 2)**: App icon and header logo are now Luis's
  dog instead of the moon (the light/dark toggle keeps its sun/moon icons -
  those are functional). Roster gained search and 8 sort options
  (RP/name/Pokédex number/level/specialty/score). The Add form's Main Skill
  is now a dropdown (was free text - typos there silently broke scoring), a
  "Missing: ..." hint appears under the disabled Save button, and a session
  counter with an Undo Last button helps when entering many Pokemon in a
  row. Team Builder's dish picker became a "Top Dishes" gallery: pick an
  island, then browse the top 5 highest-value dishes per meal type with
  each one's recommended team shown inline. Fixed a misidentified Pokemon
  (Hughie was tagged Natu, is actually Xatu).
- **2026-07-06 (usability pass)**: Roster and Team result lists now show
  Pokemon collapsed (with a species face icon) by default - tap a row to
  expand full details. Team result shows all 5 members together instead of
  a long scroll. Visual theme switched from the warm amber palette to a
  Greengrass Isle-inspired green/sky palette (light and dark).
- **2026-07-06 (later)**: Luis's real roster grew from 101 to 154 Pokemon -
  53 more bulk-extracted from new in-game screenshots and merged into the
  same importable file. Load the updated file via Roster > IMPORT (existing
  IDs are unchanged, so re-importing only adds the new ones).
- **2026-07-06**: Team Builder now supports Greengrass Isle (Expert Mode) -
  weekly main/sub favorite berries and a random bonus (Ingredients/Berries/
  Skills), with real formulas sourced from Neroli's Lab's own code (main
  favorite = 10% faster help + skill level +1, sub = normal, neither = 15%
  slower). Verified against Luis's real roster.
- **2026-07-04 (later)**: Game data gained Mew (with its Versatile skill) and
  the previously missing Helping Bonus subskill. Luis's real roster (101
  Pokemon) was bulk-extracted from in-game screenshots into an importable
  file - load it via Roster > IMPORT.
- **2026-07-04**: Visual redesign - warm cream/amber theme replacing the
  original dark purple, Tabler icons replacing emoji, added a light/dark
  toggle. Functionality unchanged. This guide created.
- **2026-07-04**: Team Builder gained the "Snorlax dish" selector and
  ingredient-aware team picking. UI translated to English. gameData
  refreshed and audited against official 2026 updates (231 species, 76
  recipes, includes all Pokemon added through the June 2026 update).
- **2026-07-03**: Roster gained species autofill (frequency, carry limit).
  Initial release: Add, Compare, Roster, and a basic island-only Team
  Builder, backed by real Neroli's Lab game data.

