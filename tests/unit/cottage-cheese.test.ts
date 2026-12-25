import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateIngredient } from "@/lib/nutrition";
import { parseIngredientLine } from "@/lib/parse-ingredient";

/** It used to count as regular cheese: 429 calories for 113 g of nonfat. */
const kcal = (line: string) => estimateIngredient(parseIngredientLine(line)).macros?.calories ?? 0;

test("cottage cheese has its own calories, by how fatty it is", () => {
  for (const line of ["113 g non-fat cottage cheese (1/2 cup)", "½ cup nonfat cottage cheese", "113 g fat-free cottage cheese"]) {
    assert.ok(kcal(line) >= 70 && kcal(line) <= 90, `${line}: ${kcal(line)}`);
  }
  assert.ok(kcal("1/2 cup low-fat cottage cheese") <= 100);
  assert.ok(kcal("1/2 cup cottage cheese") >= 100 && kcal("1/2 cup cottage cheese") <= 120);
});

test("other cheeses are left alone", () => {
  assert.ok(kcal("28 g cheddar") > 100);
  assert.ok(kcal("28 g cheese") > 100);
  assert.ok(kcal("28 g cream cheese") > 90);
});
