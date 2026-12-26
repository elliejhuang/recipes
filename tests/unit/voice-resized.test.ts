/** Doubled by voice, then doubled on the card: coming back to voice mode must not double it a second time. */
import assert from "node:assert/strict";
import test from "node:test";
import { buildIngredients } from "../../src/lib/cook/ingredients";
import { sameAmounts } from "../../src/lib/voice/cook-engine";

const lines = (...l: string[]) => buildIngredients(l.map((line) => ({ name: line, options: [{ line, selected: true }] })));
const before = lines("170 g yogurt", "2 eggs", "salt");

test("an untouched recipe, or one with a single line edited, keeps the size she asked for", () => {
  assert.equal(sameAmounts(before, before), true);
  assert.equal(sameAmounts(lines("200 g yogurt", "2 eggs", "salt"), before), true);
});
test("a recipe resized since doesn't, even though its salt line never changes", () => {
  assert.equal(sameAmounts(lines("340 g yogurt", "4 eggs", "salt"), before), false);
});
test("a recipe with no amounts has nothing to resize twice", () => {
  assert.equal(sameAmounts(lines("salt"), lines("salt")), true);
});
