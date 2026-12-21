// U15: a proper noun that starts the name keeps its capital mid-sentence when the recipe wrote it that way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineFor } from "../../src/lib/cook/ingredients";

test("U15 lineFor keeps a leading proper noun as the recipe wrote it", () => {
  assert.equal(lineFor("Greek yogurt", 1, "cup", "170 g Greek yogurt"), "1 cup Greek yogurt");
  assert.equal(lineFor("Dijon mustard", 2, "tsp", "1 tbsp Dijon mustard"), "2 tsp Dijon mustard");
  assert.equal(lineFor("Salt", 1, "tsp", "½ tsp salt"), "1 tsp salt");
  assert.equal(lineFor("Salt", 1, "tsp"), "1 tsp salt");
});

test("U15 a line that doesn't contain the name falls back to sentence case", () => {
  assert.equal(lineFor("Salt", 1, "tsp", "a pinch of something"), "1 tsp salt");
});
