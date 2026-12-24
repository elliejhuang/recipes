/** Round 7c (2026-12-23): the grader's findings. Round 8 took the grocery sync out, and with it checks c1 to c7. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCopyText, disliked, EMPTY_STATE, reviveState } from "../../src/lib/plan/checkin";

const rated = (id: number, title: string, rating: number, date: string, thisWeek = false) => ({ id, title, rating, date, thisWeek });
test("R7-c8 a rating she left out stays out in later weeks, and an older rating of the same recipe still counts", () => {
  const ratings = [rated(9, "Kale bowl", 1, "2026-12-15"), rated(4, "Kale bowl", 2, "2026-12-02"), rated(8, "Soup", 1, "2026-12-14")];
  const state = { ...EMPTY_STATE, leftOut: [8, 9] };
  const text = buildCopyText(state, [], new Date(2026, 11, 27), 0, { missed: [], targets: "", ratings });
  assert.match(text, /Recipes I don't like: Kale bowl \(2\/5\)/);
  assert.doesNotMatch(text.slice(0, text.indexOf("Plan my next week")), /Soup/);
  assert.deepEqual(disliked(ratings, state.leftOut).map((r) => r.id), [4], "the panel says the same");
  assert.deepEqual(reviveState(JSON.stringify(state)).leftOut, [8, 9]);
  assert.deepEqual(reviveState("{}").leftOut, []);
});
