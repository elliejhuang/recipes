import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIngredientLine, canonicalName } from "@/lib/parse-ingredient";
import { parseQuantity, formatMeasure } from "@/lib/units";
import { lookupFood } from "@/lib/food-data";
import { simplifyStep } from "@/lib/simplify-method";
import { parseFreeText } from "@/lib/parse-freetext";
import { parseNutritionLabel } from "@/lib/parse-nutrition-label";
import { batchesNeeded } from "@/lib/aggregate-groceries";

const parts = (line: string) => {
  const p = parseIngredientLine(line);
  return { quantity: p.quantity, unit: p.unit, name: p.name };
};
const food = (name: string) => lookupFood(name)?.keywords[0] ?? null;

test("A1: 1-1/2 cups flour is 1.5 cups", () => {
  assert.deepEqual(parts("1-1/2 cups flour"), { quantity: 1.5, unit: "cup", name: "flour" });
});

test("A1: plain ranges still take the low end", () => {
  assert.deepEqual(parts("2-3 cloves garlic"), { quantity: 2, unit: "clove", name: "garlic" });
  assert.deepEqual(parts("1/2-3/4 cup milk"), { quantity: 0.5, unit: "cup", name: "milk" });
});

test("A2: mixed-number ranges keep their unit and name", () => {
  assert.deepEqual(parts("2 1/2-3 lbs chicken"), { quantity: 2.5, unit: "lb", name: "chicken" });
  assert.deepEqual(parts("2 1/2 - 3 cups flour"), { quantity: 2.5, unit: "cup", name: "flour" });
  assert.deepEqual(parts("1 1/2 to 2 cups milk"), { quantity: 1.5, unit: "cup", name: "milk" });
});

test("A3: fl oz is a unit", () => {
  assert.deepEqual(parts("1 fl oz milk"), { quantity: 1, unit: "floz", name: "milk" });
  assert.deepEqual(parts("2 fl. oz. milk"), { quantity: 2, unit: "floz", name: "milk" });
});

test("A4: 'and' joins mixed amounts", () => {
  assert.deepEqual(parts("1 and 1/2 cups milk"), { quantity: 1.5, unit: "cup", name: "milk" });
});

test("A4: pound-and-ounce amounts sum", () => {
  const p = parts("1 lb. 2 oz. potatoes");
  assert.equal(p.unit, "lb");
  assert.equal(p.name, "potatoes");
  assert.ok(Math.abs(p.quantity! - 1.125) < 0.001);
});

test("A5: foods are matched on whole words, not substrings", () => {
  assert.notEqual(food("pineapple"), "apple");
  assert.notEqual(food("licorice"), "white rice");
  assert.notEqual(food("saltines"), "salt");
  assert.notEqual(food("peppermint"), "black pepper");
  assert.notEqual(food("lemongrass"), "lemon");
  assert.notEqual(food("ginger ale"), "ginger");
  assert.notEqual(food("oat milk"), "whole milk");
  assert.notEqual(food("watermelon"), "water");
});

test("A5: peanuts, watermelon, string beans and snap peas find their own food", () => {
  assert.notEqual(food("peanuts"), "pea");
  assert.notEqual(food("peanuts"), null);
  assert.notEqual(food("watermelon"), null);
  assert.equal(food("string beans"), food("green beans"));
  assert.notEqual(food("sugar snap peas"), "granulated sugar");
});

test("A5: plurals and ordinary names still match", () => {
  assert.equal(food("tomatoes"), food("tomato"));
  assert.equal(food("strawberries"), food("strawberry"));
  assert.equal(food("potatoes"), food("potato"));
  assert.equal(food("eggs"), food("egg"));
  assert.equal(food("black beans"), "black bean");
  assert.notEqual(food("lime"), null);
});

test("A7: fractions in durations stay whole", () => {
  assert.equal(simplifyStep("Cook for 2 1/2 hours"), "Cook — 2 1/2 hr");
});

test("A7: 'to' ranges read as a range", () => {
  assert.equal(simplifyStep("Chill for 2 to 3 hours"), "Chill — 2–3 hr");
});

test("A7: hours and minutes are one duration", () => {
  assert.equal(simplifyStep("Simmer for 1 hour 30 minutes"), "Simmer — 1 hr 30 min");
});

test("A8: a bare 'Recipe:' line is not a method header", () => {
  const r = parseFreeText("Tasty Dish\nRecipe:\n1 cup rice\n2 eggs\nCook rice.");
  assert.deepEqual(r.ingredientLines, ["1 cup rice", "2 eggs"]);
  assert.deepEqual(r.methodLines, ["Cook rice."]);
});

test("A8: a repeated Ingredients header is not an ingredient", () => {
  const r = parseFreeText("Ingredients:\n1 cup flour\nIngredients:\n2 eggs");
  assert.deepEqual(r.ingredientLines, ["1 cup flour", "2 eggs"]);
});

test("A9: thousands separators", () => {
  assert.equal(parseIngredientLine("1,000 g flour").quantity, 1000);
  assert.equal(parseIngredientLine("1,500 g flour").quantity, 1500);
  assert.equal(parseQuantity("1,5 kg").value, 1.5);
});

test("A9: nutrition label calories with a thousands separator", () => {
  const label = parseNutritionLabel("Serving size 1 cup\nCalories 1,200\nTotal Fat 8g");
  assert.equal(label?.perServing.calories, 1200);
});

test("A10: ground beef stays ground beef", () => {
  assert.equal(parseIngredientLine("1 pound ground beef").name, "ground beef");
});

test("A11: chilies depluralizes to chili", () => {
  assert.equal(canonicalName("chilies"), "chili");
  assert.equal(canonicalName("cherries"), "cherry");
});

test("A11: a can size in front of the can is kept as the unit", () => {
  const p = parseIngredientLine("1 15-oz can beans");
  assert.equal(p.unit, "can");
  assert.equal(p.name, "beans");
});

test("A11: a zero denominator doesn't swallow the unit", () => {
  const p = parseIngredientLine("1/0 cup flour");
  assert.equal(p.unit, null);
  assert.equal(p.quantity, null);
});

test("A11: batchesNeeded ignores non-numbers", () => {
  assert.equal(batchesNeeded(Number.NaN, 2), 0);
  assert.equal(batchesNeeded(2, Number.NaN), 2);
});

test("A11: a sliver of a cup doesn't read as zero", () => {
  assert.notEqual(formatMeasure(0.01, "cup"), "0 cup");
});
