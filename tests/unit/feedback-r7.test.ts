/** Feedback round 7 (2026-12-23): rated recipes go to Claude.
 * Round 8 took the grocery sync out (a swap no longer touches the list), and with it checks u1 to u6. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCopyText, EMPTY_STATE, latestRatings } from "../../src/lib/plan/checkin";
import { parseWeek } from "../../src/lib/plan/format";
import { CLAUDE_PROMPT } from "../../src/lib/plan/prompt";

const row = (title: string, rating: number, date: string, thisWeek = false) => ({ title, rating, date, thisWeek });
test("R7-u7 one rating per recipe, the latest", () => {
  const r = latestRatings([row("Kale bowl", 5, "2026-12-01"), row("kale bowl ", 2, "2026-12-09"), row("Tacos", 5, "2026-12-08")]);
  assert.deepEqual(r.map((x) => [x.title.trim().toLowerCase(), x.rating]), [["kale bowl", 2], ["tacos", 5]]);
});

test("R7-u8 the copy carries recipes she doesn't like and her rating history, once each, and nothing she swiped away", () => {
  const ratings = [row("Kale bowl", 2, "2026-12-09"), row("Tacos", 5, "2026-12-08"), row("Swiped soup", 1, "2026-12-15", true), row("Kept stew", 4, "2026-12-15", true)];
  const made = [{ id: 1, date: "2026-12-15", period: "dinner" as const, title: "Kept stew", minutes: 5, rating: 4, note: null, photoUrl: null }];
  const text = buildCopyText(EMPTY_STATE, made, new Date(2026, 11, 20), 0, { missed: [], targets: "", ratings });
  const mine = text.slice(0, text.indexOf("Plan my next week"));
  assert.match(mine, /Recipes I don't like: Kale bowl \(2\/5\)/);
  assert.match(mine, /Rated in earlier weeks: Tacos \(5\/5\)/);
  assert.doesNotMatch(mine, /Swiped soup/);
  assert.equal(mine.split("Kept stew").length - 1, 1);
  assert.equal(mine.split("Kale bowl").length - 1, 1);
});

test("R7-u9 the prompt says the grocery list fills the app's list, and to leave out disliked recipes", () => {
  assert.match(CLAUDE_PROMPT, /"groceries" is required/);
  assert.match(CLAUDE_PROMPT, /Recipes I don't like/);
});

test("R7-u10 a reply with no groceries still imports, but says so", () => {
  const meal = { id: "mon-dinner", date: "2026-12-21", period: "dinner", title: "Stew", servings: 1, ingredients: ["150 g red lentils"], steps: ["Simmer."], macros: { calories: 600, protein_g: 40, fat_g: 15, fiber_g: 12 } };
  const reply = (groceries: unknown[]) => parseWeek("```json\n" + JSON.stringify({ format: "recipe-box/week@1", week_of: "2026-12-21", targets: {}, meals: [meal], groceries }) + "\n```");
  const none = reply([]);
  assert.ok(none.ok && none.warnings.some((w) => /grocer/i.test(w)));
  const some = reply([{ aisle: "Pantry", item: "red lentils", amount: "150 g" }]);
  assert.ok(some.ok && !some.warnings.some((w) => /grocer/i.test(w)));
});
