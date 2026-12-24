# Progress

What's done, what's next, and why things are the way they are. Read this first; update it before you finish.

This repo is public: keep health details, secrets, account ids and security gaps out of this file.

**Last updated:** 2026-12-23
**Live version:** `main` at 909cd9c (PR #13), deployed on Vercel

## Now

Nothing is half-built. Next up is using the app for a real week and fixing what gets in the way.

## Next

1. Cook a meal with voice on a real iPhone, Silent mode off. Speech has never been tested on a phone.
2. Use it for one full week: plan, cook, rate, Copy for Claude, import the next plan.
3. Decide on PR #11 (Claude connector: save and read the week plan). Open, not reviewed.
4. Decide whether Your week should sync between Safari and the iPhone app. Today it's saved on each device.

### Known small issues

- If a recipe has the same step twice in a row, clearing one can confuse the two.
- Undo only covers the last thing removed.
- An ingredient choice's name can only be changed in the full editor.
- "1 14-oz can" is read as amount "1 14".
- After a week imported without groceries, voice says there's no list, though the Groceries tab still shows the last one.
- Two browser tests are timing-sensitive: `r7c` c13 and the `r6f` quick flick. Rerun them alone before trusting a failure.

## Done

| Date | What shipped | PR |
|---|---|---|
| 2026-12-23 | Rounds 5-8: always-editable recipe sheet, "Earlier this week" log, Claude's groceries and My items, roomier About me, steadier voice, saved pages for offline, iPhone install script | #13 |
| 2026-12-22 | Round 1: Your week, voice pages, Orbit photo wheel, new tab bar, iPhone app shell | #12 |
| 2026-12-21 | Overnight bug fixes, pale card redesign, Claude fallback for voice, locked tests | #10 |
| 2026-12-20 | Meal deck: import Claude's week, day-by-day cards, voice cooking | #8 |

The iPhone app was installed on a real phone on 2026-12-23. With a free Apple ID it needs `ios/install.sh` again every 7 days.

## Key decisions

**Product**
- Claude writes the week and the app is where you act on it. It is a planner, not a calorie tracker: no daily totals, no rings, just numbers.
- Your week is one editable page with a single Copy for Claude. Low ratings fill "Recipes I don't like" and go to Claude.
- Lunch and dinner are separate labels over one shared set of recipes.

**Plan**
- Swiping left leaves Skip and Swap showing. A full swipe opens Swap, and Skip always takes a tap, because skipping by accident was too easy. Right is Made it.
- No Made it, Swap or Skip buttons on the card. The swipes replace them; hidden ones remain for keyboards and VoiceOver.
- Skipped meals stay available, in the swap list and in the "Earlier this week" log.
- Renaming a recipe renames its planned meals, unless Claude gave the meal a different name.

**Groceries**
- The list comes from Claude's reply. Swaps never change it, because the shopping is already done.
- An item with no aisle (`detail` is null) is the user's own. Those move to the next week's list unless ticked, and Clear leaves them.
- The blank line for adding an item is at the end.

**Recipe sheet**
- No Edit button. Everything saves where it's typed; photo, tags and delete are under "Photo, meals and more".

**Voice**
- Common requests are handled in the app. Anything else goes to Claude Haiku 5.5 through `/api/cook/ask`.
- No Next or Back buttons: scroll or tap to move the highlight. The list stays put, and shifts only when it is taller than the screen. Every reply is also shown in writing.

**iPhone app**
- A thin native shell around the live site, using Apple's speech. Web changes reach it without a reinstall.
- Free signing, not the paid developer program.
- Never commit the signing team id in `ios/MyTable.xcodeproj/project.pbxproj`.

**Design**
- Pale cards with dark text. Colours: lemon `#efebc0`, sky `#6daedb` (never for text), carbon `#222`, grape `#4b4e6d`, thistle `#e9d2f4`.
- Roomy and quiet: few boxes, lines, shadows and icons. About me is modelled on a Headspace choice screen.

## How we work

- Run `npm run sandbox`, then `source tests/sandbox/env.sh`. It uses a local database. Treat the live database as read-only.
- For each change: write a failing test, lock it, build, then have a separate agent check it. Don't edit a locked test to make it pass.
- Before merging: `npx tsc --noEmit`, `npx eslint src tests`, `npm test`, `npm run build`, then the browser tests.
- `groceries.spec.ts` S1 always fails on a production build, because the route it uses is development-only.
- Keep `.claude/`, `results.json` and `src/app/recipes/.claude/` out of commits.
