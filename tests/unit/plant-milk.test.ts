// A12: plant milks aren't whole milk (or almonds / soy sauce).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lookupFood } from "../../src/lib/food-data";

const first = (n: string) => lookupFood(n)?.keywords[0] ?? null;

test("A12 almond, soy and oat milk get their own low-calorie entries", () => {
  for (const n of ["almond milk", "unsweetened almond milk", "soy milk", "oat milk", "1 cup soymilk"]) {
    const f = lookupFood(n);
    assert.ok(f, `${n} found`);
    assert.notEqual(first(n), "whole milk", n);
    assert.notEqual(first(n), "almond", n);
    assert.notEqual(first(n), "soy sauce", n);
    assert.ok(f!.kcal < 60, `${n} kcal ${f!.kcal}`);
  }
  assert.equal(first("whole milk"), "whole milk");
  assert.equal(first("2 cups milk"), "whole milk");
  assert.equal(first("coconut milk"), "coconut milk");
});
