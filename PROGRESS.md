# Progress

What's done, what's next, and why things are the way they are. Read this first; update it before you finish.

This repo is public: keep health details, secrets, account ids and security gaps out of this file.

**Last updated:** 2026-12-26
**Live version:** `main` after PR #45, deployed on Vercel. PR #44 (icons) is merged but not live yet: Vercel hit its daily build limit on Dec 26, and the next build of `main` brings it in.

## Now

Rounds 9 to 11 are live, and so is all of round 12 (Ellie, Dec 25):

- Plan's "To make / Skipped / Made" switch, with undo and "Make today" (PR #28; now Make and History, PR #38).
- Voice: answers come in the unit asked for, replies start sooner, and a ring around the orb shows when it's listening (PR #26). Grams, conversions and replacements get a proper answer (PR #29).
- Cottage cheese has its own calories instead of counting as regular cheese. Six recipes with estimated calories keep the old number in the Swap list until they are next edited; the recipe itself shows the new one.
- Voice mode's steps scroll as a wheel, like the alarm picker (PR #27). Two locked tests describe the old list and fail: `r6a` R6-2 (wants the yellow on the step itself, not on a band behind it) and R6-4 (wants the list to rest wherever the finger leaves it). They need the separate checker.
- New name and icon: Figg, with the side-eyeing fig (PR #30). Needs one iPhone reinstall.

The new icon, the same side-eye on a cut-open purple and red fig, is merged (PR #34). The iPhone shows it after a reinstall.

Voice answers start with the number asked for; the rules answer only when every word fits the question, otherwise Claude does; half a sentence waits for the rest; `/cook/log` ("What it heard" on the Talk page) keeps the last 60 turns on the phone (PR #32). Replies stay in Apple's voice; a Kokoro version is saved, unmerged, in PR #33.

Live (PR #35, Ellie, Dec 26): voice mode is gone from the tab bar and opens only from an open meal card. The cooking screen takes the card's colour, starts on the ingredients, and keeps the microphone off until the fig is tapped. The band behind the current step and the timer are pale white now, since yellow vanished on yellow cards. Three locked tests describe the old bar button and fail: `r1b` R1b-2 and the first two in `r6e`. They need the separate checker. A size asked for by voice is no longer applied again once the recipe itself was resized on the card (PR #36).

Live (PR #43, Ellie, Dec 26, after seeing the fig colours): honey for breakfast, so it isn't a second pink beside lunch; the fig rolls along the Make and History switch, whole on Make and bitten on History; Spin has a fig slice that turns with the wheel; a recipe without a photo shows the app icon's fig instead of its first letter, and the add tile is a whole fig; the tab bar's highlight no longer turns square on iPhone while it slides (a "fully round" radius is now given in real pixels). Tests: `fig-look.spec.ts`.

Live (PR #45, Ellie, Dec 26, picked from pictures): the fig on a recipe without a photo is half faded, on the plate's own off-white instead of rose, so it reads as a placeholder; the add tile is a round fig slice instead of a purple whole fig.

Live (PR #39, Ellie, Dec 26: "a little more figg coded"): the colours come from the icon, and the voice button is the fig itself, whose eyes show what voice mode is doing. Tests: `fig-look.spec.ts`. Locked tests that name the old colours or say "orb" fail and need the separate checker (listed in PR #39).

Live (PR #37, Dec 26): recipe photos sit on decorated plates, on the wheel, in the recipe sheet and on the recipe page. Nine rims in fig colours, drawn in `src/components/plate.tsx`; the list and its order are in `src/lib/plates.ts` (never reorder it, or recipes change plates). No eyes on plates (Ellie). Tests: `feedback-r14-plates.spec.ts`. Fig slices, purple checks and petals were redrawn, calmer and more realistic (PR #41).

Live (PR #42, Dec 26): the Photo sheet can turn a photo a quarter turn and pick which plate it sits on (`recipes.plate`, from `drizzle/0013_plate.sql`, already on the live database). Turning saves a new, upright picture and leaves the old file in storage. A recipe with no plate picked keeps the one it was dealt.

Live (PR #36, round 13, Ellie's voice call on Dec 26): add ingredient at the left edge with an example; ½×, 2× and 4× on the recipe sheet and on an open Plan card; bolder macros on Plan cards; the swap sheet in the meals' colours with photos; Skipped laid out like Made; repeats aren't added to the wheel, the swap list or the plan. Tests: `feedback-r13.spec.ts`, `scale-line.test.ts`.

Live (PR #38, round 14, Ellie, Dec 26): Plan's switch is Make and History. History lists made and skipped meals together, from every week, each with a way back into the plan.

Live (PR #40, Ellie, Dec 26: "making the animations more intentional like the card color expanding to fill the background"): a card's colour grows into the cooking screen with its title, and closing shrinks it back onto that card, still open and where it was; a recipe's photo travels between the wheel, or a History row, and its sheet; one white pill slides between tabs while the list fades in; a swapped meal settles into its card and the word History answers a skip. Tests: `feedback-r14-motion.spec.ts`. Not yet seen on an iPhone.

Merged, live with the next build (PR #44, Dec 26): small painted icons for breakfast, lunch, snack, dinner and dessert, on every meal card, the swap sheet, the Recipes menu and the Meals choices, and the tab bar and the add-to-wheel page redrawn to match. Tests: `food-icons.spec.ts`. Locked `r1` R1-6 looks for the old apple icon by its library name and fails; Groceries is still an apple. It needs the separate checker.

Silent mode: Safari speaks on an audio session the page can't control, so replies there can't be made to ignore the switch without playing them as audio files. The iPhone app's own fix (PR #21) is in `ios/` and needs a reinstall; `/cook/log` says whether the installed app has it.

## Next

1. Check on the Mac that the iPhone app still builds, then reinstall it once (`ios/install.sh`), for the new name and icon (PR #30) and the voice changes under `ios/` (PR #26).
2. Have the grader re-record `tests/LOCK-*.sha256`. Rounds 9, 10 and 12 changed 18 of those specs because the design they describe changed. `tests/LOCK.json` is up to date.
3. Cook a meal with voice on a real iPhone, Silent mode off. Speech has never been tested on a phone.
4. Use it for one full week: plan, cook, rate, Copy for Claude, import the next plan.
5. Decide on PR #11 (Claude connector: save and read the week plan). Open, not reviewed.
6. Decide whether Plan next week should sync between Safari and the iPhone app. Today it's saved on each device.

### Known small issues

- Undo only covers the last thing removed.
- An ingredient choice's name can only be changed in the full editor.
- "1 14-oz can" is read as amount "1 14".
- Some browser tests are timing-sensitive: `r7c` c13, the `r6f` quick flick, and `r8` R8-2 and R8-3, which tap before the page has loaded. Rerun them alone before trusting a failure.

## Done

| Date | What shipped | PR |
|---|---|---|
| 2026-12-25 | Round 12: Plan's To make / Skipped / Made switch, faster voice replies, steps as a wheel, the name Figg and its icon | #26, #27, #28, #30 |
| 2026-12-24 | Round 11: even spacing, photos in Copy for Claude, bigger centered ingredients in voice mode | #25 |
| 2026-12-24 | Simpler calories sheet: a big total and one line per ingredient | #22 |
| 2026-12-24 | Rounds 9-10: swipes with a halfway stop, Ingredients and Steps switch, everything editable in the recipe sheet, calories sheet, profile photo and history, Apple Health, continuous voice, first spacing fixes | #21 |
| 2026-12-23 | Rounds 5-8: always-editable recipe sheet, "Earlier this week" log, Claude's groceries and My items, roomier About me, steadier voice, saved pages for offline, iPhone install script | #13 |
| 2026-12-22 | Round 1: Your week, voice pages, Orbit photo wheel, new tab bar, iPhone app shell | #12 |
| 2026-12-21 | Overnight bug fixes, pale card redesign, Claude fallback for voice, locked tests | #10 |
| 2026-12-20 | Meal deck: import Claude's week, day-by-day cards, voice cooking | #8 |

The iPhone app was installed on a real phone on 2026-12-23. With a free Apple ID it needs `ios/install.sh` again every 7 days.

## Key decisions

**Product**
- Claude writes the week and the app is where you act on it. It is a planner, not a calorie tracker: no daily totals, no rings, just numbers.
- Copy for Claude puts the words first, then each photo as its own clipboard item, so the app pasted into needn't pick one. Browsers that can't do that get the words alone. "Copy only the words" shows after a copy with photos.
- Plan next week is one editable page with a single Copy for Claude. Low ratings fill "Recipes I don't like" and go to Claude.
- Lunch and dinner are separate labels over one shared set of recipes.

**Plan**
- Swiping left halfway leaves Swap and Skip showing, to tap. All the way skips. Past the two buttons the card drags at half speed, because skipping by accident was too easy. Right is Made it.
- The Ingredients and Steps switch shows on closed cards too; tapping a half opens the card to it.
- No Made it, Swap or Skip buttons on the card. The swipes replace them; hidden ones remain for keyboards and VoiceOver.
- Plan has two lists behind one switch: Make, and History (Ellie, Dec 26; it was To make, Skipped and Made for a day). History mixes made, skipped and swapped-out meals, newest first, and goes back through every week. The end of the row has the stars, or the word Skipped or Swapped.
- "Make again" adds a copy of the meal to today, so the old one keeps its day and rating. Swapped-out meals from earlier weeks aren't listed, only made and skipped ones.
- Macros on a card are four bold numbers with their names under them (Ellie, Dec 26: the single small line was hard to see). Still no rings.
- The same dish has a new recipe every week, so "already on the wheel" goes by name as well as by recipe. A swap's photo does too. Swap leaves out wheel recipes already in the plan, and pasting the same reply twice adds nothing.
- "Make today" adds a skipped or swapped-out meal to today and leaves the rest of the plan alone. "Undo skip" shows only while its day is still ahead, and "Undo swap" only while the meal that replaced it hasn't been made or skipped.
- Renaming a recipe renames its planned meals, unless Claude gave the meal a different name.

**Groceries**
- The list comes from Claude's reply. Swaps never change it, because the shopping is already done.
- An item with no aisle (`detail` is null) is the user's own. Those move to the next week's list unless ticked, and Clear leaves them.
- The blank line for adding an item is at the end.

**Recipe sheet**
- No Edit button. Everything saves where it's typed; tap the photo, tags or calories to change them, each in its own bottom sheet.
- The calories sheet opens as the per-serving total and a plain list, one number a line. Tapping an ingredient opens its Scan label and calories, protein, fat and fiber, one ingredient at a time. Carbs and sugar follow the calories.

- ½×, 2× and 4× rewrite the amounts themselves, so Plan, voice mode and calories all follow; servings change with them. Undo restores every line as written. Half of 1 serving stays 1 serving with half the calories, and meals still in the plan take that number. The rules for what in a line scales are in `scale-line.ts`.

**Voice**
- Common requests are handled in the app. Anything else goes to Claude Haiku 5.5 through `/api/cook/ask`.
- An answer uses the unit that was asked for, from the weight in the line's brackets ("1 Oikos cup (150 g)") before the food table. If it can't be worked out, Claude gets the question; it never falls back to the recipe's unit.
- Spoken conversions have a few cup weights of their own (`CUP_G` in `intents.ts`), such as pumpkin puree and egg whites, kept apart from the food table so calories stay as they are.
- A replacement is read out only when the recipe has saved swaps. Otherwise, or when the question names another food, Claude answers with an amount in grams.
- In the iPhone app a half-second pause ends a sentence that is already a whole question. Changes and timers wait for the app's full pause. A question for Claude is sent during that pause, so the two waits overlap.
- The voice button is Figg from the icon: looks aside while waiting, at you while listening, up while thinking, and bobs while talking. The ring and ripples around it mean listening and nothing else. A turning arc is thinking.
- No Next or Back buttons. Steps are a wheel like the iPhone's alarm picker (Ellie, round 12; before that the list stayed put): scroll or tap, and it always settles with one step on the yellow band in the middle. Every reply is also shown in writing.
- Ingredients page: one centered line each, 22-26px (32 was too big for Ellie), the largest size at which the whole list stays on one line. A line too long even at 22px wraps instead of shrinking the rest (about 2% of a sample of real ones; Ellie's limit is 5%).

**iPhone app**
- A thin native shell around the live site, using Apple's speech. Web changes reach it without a reinstall.
- Free signing, not the paid developer program.
- Never commit the signing team id in `ios/MyTable.xcodeproj/project.pbxproj`.

**Motion**
- Something moves only to show where it came from or went. It's in `src/lib/motion/`: `card-reveal` (card to cooking screen), `photo-flight` (recipe photos), `use-sliding-pill` (tabs), `curves`. Nothing over 420ms, and reduced motion only fades.
- The colour starts on the tap and the page changes 200ms later, once it's covered. Changing sooner showed Plan's loading screen around the growing card. If the next page doesn't come in 4 seconds the colour lifts.
- The Made it swipe, the wheel's spin and the season section were left alone; Ellie likes them as they are.

**Design**
- Food icons are in `src/components/food-icons.tsx`: the plates' colours inside a fig-skin line, edges a little uneven, no eyes. The line turns cream on fig purple (`onFig`) so red still stands out there. Arrows, X, plus and the season icons stay plain lines.
- The app is called Figg (was My Table), a made-up food word. The icon is a fig cut open, on rose: flat shapes, no shadows. It replaced a slate fig on blue that looked like garlic (Ellie, Dec 25). It's drawn in `src/lib/app-icon.tsx`, with a 1024px copy in `ios/MyTable/Assets.xcassets`. The Xcode project keeps the name MyTable and the same app id, so the phone updates the app instead of adding a second one.
- The repo is `figg` (was `recipes`) and the Mac folder is `~/Developer/figg` (was `recipe-box`), renamed 2026-12-26. Keep `recipe-box` in the saved-data keys and the `recipe-box/week@1` plan format, or saved check-ins and old plans stop loading. Keep the Vercel address and `ios/MyTable` until the iPhone app is rebuilt, because it opens that address.
- Anything you tap that says a word is a rounded rectangle (`rounded-btn`, or `rounded-btn-sm` under 44px), not a pill. Round buttons hold only an icon. Small labels you only read stay pills.
- Recipes have painted plates, flat shapes only. A recipe keeps its plate everywhere because it goes by the recipe's id, so two neighbours on the wheel can now and then match. The wheel's pick is 212px, up from 190, to win back some of the photo the rim takes.
- Hint text is `#6e6e73`, short, and never takes two lines.
- Undo sits above the bottom bar and never touches it.
- Spacing: 20px sides on pages and sheets (Groceries is 16px, Ellie's ask), 20px inside cards, 12px between cards, 24px between sections, 8px from a label to its content. Page titles 28px medium, sheet titles 20px medium. Voice mode (24px sides) and the calories sheet title (22px) don't follow this yet.
- The room under a page's last item is `--page-bottom` in `globals.css`, larger when the tab bar shows. Pages don't add their own.
- Pale cards with dark text. Colours, from the fig icon (Dec 26, replacing lemon, sky, Dusty Grape and thistle): fig `#5d3b66` for buttons, the tab bar and quiet text; honey `#fbeac2` for breakfast; blush `#fbdadd` for lunch; lilac `#e8d8ee` for dinner; sage `#dde8d0` for snacks, dessert and the Groceries page; rose `#f3a9b8` only behind the fig. They're named in `globals.css`, so change them there.
- Roomy and quiet: few boxes, lines, shadows and icons. About me is modelled on a Headspace choice screen.

## How we work

- No Vercel test versions (Ellie, Dec 26): `vercel.json` builds only `main`, because the daily build limit is shared by every project in the account. Show pictures before merging, and group small changes into one pull request. The branch pattern is `**` because a single `*` doesn't match names with a slash. A branch made before this change still builds until `main` is merged into it.
- Run `npm run sandbox`, then `source tests/sandbox/env.sh`. It uses a local database. Treat the live database as read-only.
- For each change: write a failing test, lock it, build, then have a separate agent check it. Don't edit a locked test to make it pass.
- Before merging: `npx tsc --noEmit`, `npx eslint src tests`, `npm test`, `npm run build`, then the browser tests.
- `groceries.spec.ts` S1 always fails on a production build, because the route it uses is development-only.
- Keep `.claude/`, `results.json` and `src/app/recipes/.claude/` out of commits.
