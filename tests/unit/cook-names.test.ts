// U1: cook mode keeps the recipe's own capitals (proper nouns, acronyms).
import { test } from "node:test";
import assert from "node:assert/strict";
import { nameOfLine, lineFor } from "../../src/lib/cook/ingredients";

test("U1 nameOfLine keeps proper nouns and acronyms as written", () => {
  assert.equal(nameOfLine("plain Greek yogurt, 2%"), "Plain Greek yogurt");
  assert.equal(nameOfLine("2 tbsp Dijon mustard"), "Dijon mustard");
  assert.equal(nameOfLine("BBQ sauce"), "BBQ sauce");
  assert.equal(nameOfLine("3 oz Parmigiano-Reggiano, grated"), "Parmigiano-Reggiano");
  assert.equal(nameOfLine("1 tsp salt"), "Salt");
});

test("U1 lineFor lowercases only the sentence-start capital", () => {
  assert.equal(lineFor("Plain Greek yogurt", 1, "cup"), "1 cup plain Greek yogurt");
  assert.equal(lineFor("BBQ sauce", 2, "tbsp"), "2 tbsp BBQ sauce");
  assert.equal(lineFor("Salt", 1, "tsp"), "1 tsp salt");
});
