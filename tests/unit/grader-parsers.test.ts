// Grader: whole-word food matching (A5 fix) must not lose foods that used to
// find the right entry through a compound word.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupFood } from "@/lib/food-data";

const food = (name: string) => lookupFood(name)?.keywords[0] ?? null;

test("grader A5: compound names of known foods still find them", () => {
  assert.equal(food("applesauce"), food("apple"));
  assert.equal(food("black peppercorns"), food("black pepper"));
  assert.equal(food("broccolini"), food("broccoli"));
  assert.notEqual(food("apple"), null);
  assert.notEqual(food("broccoli"), null);
});

test("grader A5: the substring fixes still hold", () => {
  assert.notEqual(food("pineapple"), food("apple"));
  assert.notEqual(food("peppermint"), food("black pepper"));
});
