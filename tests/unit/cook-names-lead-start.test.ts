/* eslint-disable @typescript-eslint/no-explicit-any */
// Grader (U15 follow-up): a recipe line that starts with the name ("Salt, to taste") carries a
// sentence-start capital, not a proper noun, so a changed amount still lowercases it mid-sentence.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineFor, nameOfLine } from "../../src/lib/cook/ingredients";
import { applyEffect } from "../../src/lib/voice/cook-engine";

test("grader: lineFor lowercases a name that only had the line's sentence-start capital", () => {
  assert.equal(lineFor("Salt", 1, "tsp", "Salt, to taste"), "1 tsp salt");
  assert.equal(lineFor("Kosher salt and pepper", 1, "tsp", "Kosher salt and pepper"), "1 tsp kosher salt and pepper");
  assert.equal(lineFor("BBQ sauce", 2, "tbsp", "BBQ sauce, for brushing"), "2 tbsp BBQ sauce");
  assert.equal(lineFor("Greek yogurt", 1, "cup", "170 g Greek yogurt"), "1 cup Greek yogurt");
});

test("grader: set-amount on a quantity-less line doesn't leave 'Salt' capitalised mid-sentence", () => {
  const line = "Salt, to taste";
  const ing = { id: "s#0", name: nameOfLine(line), line, quantity: null, unit: null, options: [line], base: line,
    original: { line, quantity: null, unit: null } };
  const ctx = { ingredients: [ing] } as any;
  const out = applyEffect(ctx, { type: "set-amount", id: "s#0", quantity: 1, unit: "tsp" } as any);
  assert.equal(out.ingredients[0].line, "1 tsp salt");
});
