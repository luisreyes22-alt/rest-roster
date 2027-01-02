# DrowsyCraft Design System

People come here from Pokémon Sleep, so DrowsyCraft should feel like the next screen of the game:
same words, same order, same color meanings. Icons are ours or Phosphor's, ingredients, islands and the Board's cup are our
drawings (`dishart.js`: `IngredientIcon`, `IslandPicture`), the type is open source, sprites come from PokéAPI, and dishes
(`DishPicture`) show the game's picture from Neroli's Lab, with our drawing when it can't load.

Colors, sizes and component classes live in the `<style>` block of `index.html`. This file explains
how to use them; it doesn't repeat their values.

## Rules

1. **The game's words.** Main Skill, Sub Skills, Nature, Frequency, Carry Limit, RP, Lv. 25, Box. Our own
   number is always Power, never RP or score.
2. **The game's order** on a Pokémon's page and in the Add form. Power goes first because it's why people come.
3. **One main button per screen** (`.btn`). Everything else is `.btn.quiet`. Removing takes two taps.
4. **Sentence case**, short words, no abbreviations. Say what happens: "Save a copy", not "Export JSON".
5. **Readable**: text 13 px or more (12 px only in badges), contrast 4.5:1 in both themes, things to tap 44 px
   where possible. Inputs are 16 px so phones don't zoom in.
6. **Real controls**: `button`, `select`, `label`, `details`. Never a clickable `div`.

## Look

| What | Day | Night |
|---|---|---|
| Page | ivory cards on dream cream (`#FAF6EE`), a little pinker at the top; second texts in cozy brown (`#6E493A`) | midnight navy (`#1B243B`) with cards in soft navy (`#283756`) |
| Behind a screen's drawing (`--art-*`) | the owner's pastel for that screen, only as a background: they're too pale for words or icons | the same, deeper |
| Our drawings | awake, only at the top of Home | asleep, only at the top of Home |
| What you can tap, and what is chosen (`--accent`) | purple | lavender |
| Better than before (`--gain`), and nothing else | green | light green |
| Winning, shiny (`--gold`), and look at this: missing, wrong or not counted (`--warn`) | gold | gold |
| Information (`--info`): what's covered, on its way or estimated | blue | light blue |
| Removing (`--danger`) | red, only on the button that confirms it | the same |
| Berries, ingredients, skills, all (`--specialty-*`) | teal, copper, periwinkle, slate | the same, lighter |
| Behind a Pokémon or ingredient | lilac circle behind a Pokémon, cream behind an ingredient | blue circle, lighter behind a Pokémon (`--behind-mon`) so the dark ones show |
| Gold icons (sparkle, crown, lightning) | `--gold-icon`, darker than the gold borders | bright gold |

One color, one meaning. A button that starts a removal is grey, with the trash can and its verb (`.btn.danger`); only the one
that confirms it is red (`.btn.danger.solid`, or `data-sure`). One filled button (`.btn`) per screen, for its main action; the others are `.btn.quiet`, without a border. Several that weigh the same are all quiet.

Snorlax's strength is always "strength a day" with the barbell (`StrengthADay`), in three figures, and Power is a Pokémon's own number.
What it's made of opens by tapping it (`StrengthTap`), and those parts add up to the number shown.

Type is M PLUS Rounded 1c (500, 700, 800). Its request lists the characters we use so it stays small; add new
ones to the address in both `index.html` and `sw.js`.

## Pieces

| Class | Use |
|---|---|
| `.bar` | Section title, with a line that fades to its right |
| `.tag` + `.row` | Grey label with its value beside it |
| `.bubble`, `.count` | Berry or ingredient in a circle, with how many |
| `.sub.gold/.blue/.white` | Sub skill, colored by `rarity` in gameData.json |
| `.locked-tag` | Dark "Lv. 50" tag on something not unlocked yet |
| `.skill` | Main skill, with its lightning in the skills color |
| `.nature`, `.up`, `.down` | Nature with ▲▲ and ▼▼ |
| `.mon-head` | Name card: RP, level, name |
| `.tiles`, `.tile` | The Box grid |
| `.sheet`, `.sheet-foot`, `.back` | A Pokémon's page over the screen, with its bottom bar |
| `.home-shortcut`, `.steps` | Home shortcuts (hidden on a computer, where the sidebar has them) and first steps |
| `ScreenLink`, `MenuSheet`, `.skip-link` | Screen links are real `<a href="#view">` so they open in a new tab; the phone's screens that aren't in its bar, in the sidebar's groups, each with the owner's drawing and a line saying what it's for (`MENU_WORDS`); the keyboard skip link |
| `ScreenArt` (`.screen-art`), `PageHead art` (`.page-head[data-art]`) | The owner's drawing of a screen (`menu-art.webp`), in Menu, Home's shortcuts and the card at the top of that screen. A new screen shows its icon in Menu, and a plain title, until it has one |
| `BarArt` (`.bar-art`) | The owner's drawings in the top bar, the phone's bar and the computer's menu (`bar-art.webp`), one for day and one for night; `off` is grey with a line across. The computer's menu uses `ScreenArt` for the other screens |
| `.home-page` | Home from 1100 px: shortcuts on top, week and strongest left, to-do right |
| `.home-page.with-board`, `.home-board`, `.home-ranks` | Home of someone who plays in the Board (My week): it goes after what to do, with everyone's place |
| `.camp` | Good Camp Ticket switch, and one per event in Dream Team |
| `TeamPicks` (`.team-pick`), `.dish-pick`, `.faces`, `.face-event` | Dream Team's choices: a team in one line, with a bar beside the best one's, and a dish with its team; `data-event` marks the event's, `aria-pressed` the one shown |
| `MemberRow` (`.member`), `BringsLine` | Someone on a team: a row with what it brings in small, which opens with a tap |
| `.slot`, `TeamPicker`, `TeamVersus`, `TeamNotes`, `TeamChanges` | My team: its five spots to tap, the list to choose from, its bar beside the strongest's, what it does well (green) or lacks (gold), and the changes that add the most |
| `.dish-list`, `.dish-row` | Dishes: a dish, how often its team makes it, what it takes and its five faces; open, what they find and bring |
| `.menu-dish` | Dream Team: a dish the team cooks, how often, and a small box for its recipe level |
| `.seed` | Someone in Seeds & Mints; `data-best` on the first |
| `.seed-list` | The Seeds & Mints list: two columns from 1100 px, the rest go under it |
| `.chip` | Choices, filters and tabs inside a screen, with `aria-pressed`; 44 px tall |
| `.hero` | Home's picture with the week, and the island and kind of dish, each with its drawing (`IslandPicture`, `DishTypePicture`). Text stays on its left side, over the wall |
| `Race` (`.race`, `.medal`) | Everyone's place with a bar beside the first one's: gold for the first, lavender for you |
| `PlayerFace` (`.player-face`), `PlaceFace` (`.place-face`) | A player's Pokémon with a face for how they're doing (`DishArt.playerFace`, `player-faces.webp`); the second one, in `Race`, has the medal small on its corner, or only the medal for who has no drawing |
| `RaceTap` (`.race[data-tap]`), `OlderNumber` (`.older`) | `Race` on a phone, in the Board: two lines each, the rest with a tap; and the day of a number that isn't from the newest one's, on gold |
| `SeasonStrip` (`.season-strip`) | The season's points in one line, at the top of This week on a phone |
| `PaceNote` (`.pace`) | What it takes to pass someone, on light blue |
| `StrengthADay` (`.strength`), `StrengthTap` (`.strength-tap`) | "142,000 strength a day"; the second one opens to show its parts |
| `TeamStrength` (`.team-sum`), `StrengthParts` | A team's total and how much comes from berries, skills and dishes, and of it, from the event and the area bonus |
| `BonusesMissing` (`.bonus-missing`) | Says the best island for the Board isn't known until every area bonus is typed, with the button to type them |
| `MintAsk` (`.change-table`) | Asks before a mint is applied, with what changes, now and after |
| `FilterSheet` (`.filters`), `.filter-pick`, `TypeIcon` | The Box's and Who to raise's filters: a window laid out like the game's search, with pictures to tap. Type colors are `--type-*`, with Phosphor drawings (the dragon is ours) |
| `FilterButton`, `QuickFilters` | What opens it, lavender with a number when something is on; the ones used most, and a chip to take each one off |
| `IslandPicture` (`.island-pic`), `.place` | An island's scene, beside its name; `named` when it stands for it |
| `SpecialtyDot`, `.tile[data-specialty]` | A specialty: its color, always with its drawing |
| `Brings` (`.brings`) | What a Dream Team member brings a day: a drawing, the number and what it counts |
| `Gives` (`.gives`), `EventBonus` | What an event gives, the same way |
| `.go-fold` | Where to go for a later event, folded, with its islands' pictures on the row |
| `Champion` (`.champion`) | Mondays: who won the week, celebrating, or our cup (`DishArt.trophy`) for who has no drawing |
| `.sr-only` | Words only a screen reader needs, beside a drawing |
| `.chips.seg` | A switch: one of two to four choices sharing a track. Use it when exactly one is always on; filters stay `.chip` |
| `.btn.danger` | Remove: grey until the first tap, red to confirm |
| `.raise` | Who to raise: a `details` card with the cost and the gain, and under it what they have in What I can pay |
| `.go` | Who can go: the one leaving, big, the better one small beside its name, one button to compare them, and the rest when it's opened |
| `NameLv` | A Pokémon in a list: its name and then its level, never split |
| `.card.fold` | A card that is only a `details`, closed at the height of one row |
| `.dt-tools`, `.box-tools` | Small actions with the icon over the name |
| `.chips.fit` | A chip row where every choice must show: under 375 px the chips get smaller instead of scrolling |
| `.card-title` | A card's heading (19 px). Every card on a screen uses it, so they read the same |
| `.board-table` | Small number table, best of each row marked and bold |
| `.rank`, `.power-rank` | Snorlax's rank: its ball (our drawing, `--ball-*`) and number; only the number where a name doesn't fit |
| `.player-shinies` | Shiny Log: a player's folded list, with their name, latest three and how many always in sight |
| `MedalPicture` (`.award`) | A medal: gold for leading a count; a milestone's `data-tier` goes from 0 (dashed, not yet) to bronze, silver, gold and master, which has the crown |
| `MedalPlayers`, `PlayerProfile`, `MedalTable` | Each player with their medals, which opens their profile; everyone's numbers side by side, on a phone under each medal's name |
| `.shiny-grid`, `.shiny-tile` | Shiny Log: a player's shinies; `aria-pressed` to choose, `aria-expanded` for the one open |
| `.compare-table` | `.board-table` in Compare: names are links to each card, headers can wrap, smaller under 360 px |
| `.cover-list`, `.cover`, `.cover-bar` | What you're missing: one `details` card per ingredient or berry, with its bar (gold when it could be better, blue when it's covered) |
| `Empty` (`.empty`) | Nothing here yet: the character, one sentence and one button. Every empty screen and the one that couldn't load use it |
| `Setting` (`.set`, `.set-list`) | A row in Settings: icon, name, what it does and a switch or a button |
| `.heads-up` | Something to know before doing it, with the attention icon |
| `WeekChart`, `YearMap` | The week's numbers as lines (`--line-1` is always you, the rest in the Board's order), with the same in a table; a square for each week of a season |
| `EventCalendar` | Four weeks with a bar for each event |
| `Sparks`, `ShinyMoment`, `.moved-up` | With a screen's drawing hopping in, the only things that move: winning the week, a new shiny and going up a place. Once each, under two seconds, never with reduced motion |
| `MatchCard` | Match Point: a word, a range for each player and what to do. Only where `#matchpoint` was opened |
| `.toast` | What just happened, above the tab bar; `data-bad` when something failed. One icon, no symbols in the text |
| `Notice`, `.notice-line` | Stays until dealt with. What went wrong always shows; the others one at a time (`dataNotices`) |
| `Ask` (`.ask`) | A question over the screen, instead of the browser's own window |
| `.sheet-foot[data-sure]` | The bottom bar while it asks before removing |
| `.berry-fields`, `.berry-list` | Expert Mode's favorite berries, and the list that opens across them |
| `.bulk` | Edit many at once: cards under 1360 px, a table above |
| `.compare-picked` | Wrapping `.chips` row of the Pokémon being compared, each with a remove icon |
| `.card`, `.field`, `.pair`, `.hint` | Boxes, labelled inputs, two inputs side by side, small help text |
| `.field-error`, `aria-invalid` | A wrong value: red border on the input and one line under it saying what fits |
| `.check` | A tick box in a 48 px row, lavender border when ticked; a `.hint` inside explains it |
| `.scan-card`, `.scan-pics` | A scan's cards; the recording's picture with the app's picture beside it |
| `.menu` | A button's drop-down list: `.menu-label` group titles, `.menu-main` first highlighted row, `.menu-danger` the row that removes, grey, `.menu-confirm` asks before a removal |

A card has one border. What's inside it is told apart by space or a `--surface-alt` background, never by a second border.

## When you change something

New text needs its line in `spanish.txt` (`English = Spanish`, with `{}` for what changes). The app's own words stay in English in the code;
the game's names aren't translated. `npm run test:screens` fails if a screen has English sentences left in Spanish.

Check day and night, at 320, 375 and 1280 px wide, and bump `CACHE_NAME` in `sw.js`.
