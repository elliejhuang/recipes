import { test } from "node:test";
import assert from "node:assert/strict";
import { perServingFactor, scaleLine, scaleServings } from "@/lib/scale-line";
import { parseIngredientLine } from "@/lib/parse-ingredient";

const cases: [string, number, string][] = [
  ["200 g chicken breast", 2, "400 g chicken breast"],
  ["75 g blueberries", 0.5, "37.5 g blueberries"],
  ["1 1/2 cups rice", 2, "3 cups rice"],
  ["1½ cups rice", 0.5, "¾ cup rice"],
  ["1 cup rice", 2, "2 cups rice"],
  ["2 cups rice", 0.5, "1 cup rice"],
  ["1/2 tsp cinnamon", 4, "2 tsp cinnamon"],
  ["1 tablespoon oil", 2, "2 tablespoons oil"],
  ["1-2 tsp chili flakes", 2, "2-4 tsp chili flakes"],
  ["2 large eggs", 2, "4 large eggs"],
  ["2 cloves garlic", 0.5, "1 clove garlic"],
  ["1,000 g flour", 2, "2000 g flour"],
  // The weight of the whole line follows; the size of one can doesn't.
  ["1 cup (150 g) yogurt", 2, "2 cups (300 g) yogurt"],
  ["15 ml olive oil (1 tbsp)", 2, "30 ml olive oil (2 tbsp)"],
  ["2 (15 oz) cans black beans", 2, "4 (15 oz) cans black beans"],
  ["2 chicken thighs (120 g each)", 2, "4 chicken thighs (120 g each)"],
  ["1 14-oz can tomatoes", 2, "2 14-oz cans tomatoes"],
  ["1 pan (8 in)", 2, "2 pan (8 in)"],
  ["1 cup plus 1 tbsp flour", 2, "2 cups plus 2 tbsp flour"],
  ["1 lb 2 oz potatoes", 2, "2 lb 4 oz potatoes"],
  ["half a lemon", 2, "1 lemon"],
  ["170 g plain Greek yogurt, 2%", 2, "340 g plain Greek yogurt, 2%"],
  ["7up", 2, "7up"],
  ["Salt, to taste", 2, "Salt, to taste"],
];
for (const [line, factor, want] of cases) test(`${line} × ${factor}`, () => assert.equal(scaleLine(line, factor), want));

test("the app reads the scaled amount as that much more", () => {
  for (const [line, factor] of cases) {
    if (line === "7up") continue; // the parser reads its 7 as an amount; the line itself is left alone
    const was = parseIngredientLine(line).quantity;
    const now = parseIngredientLine(scaleLine(line, factor)).quantity;
    if (was === null) assert.equal(now, null, line);
    else assert.ok(Math.abs(now! - was * factor) < 0.03, `${line}: ${was} → ${now}`);
  }
});

test("halving a recipe for 1 keeps 1 serving with half in it", () => {
  assert.equal(scaleServings(1, 0.5), 1);
  assert.equal(perServingFactor(1, 0.5), 0.5);
  assert.equal(scaleServings(4, 0.5), 2);
  assert.equal(perServingFactor(4, 0.5), 1);
  assert.equal(perServingFactor(3, 0.5), 0.75);
});
