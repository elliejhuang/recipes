// Grader: regressions from the C1 and C8 fixes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIngredients } from "@/lib/cook/ingredients";
import { fixtureCook } from "@/lib/cook/fixtures";
import { stepsOf } from "@/lib/cook/server";
import { interpret, type CookCtx } from "@/lib/voice/cook-engine";

const fresh = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title,
  recipeServings: fixtureCook.recipeServings,
  steps: fixtureCook.steps,
  step: 0,
  ingredients: buildIngredients(fixtureCook.slots),
  baseMacros: fixtureCook.macros,
  groceries: fixtureCook.groceries.map((g) => ({ ...g })),
  today: fixtureCook.today,
  pendingSwap: null,
  pendingFinish: false,
  focus: null,
  timerLeft: null,
  lastReply: null,
  ...over,
});
const types = (p: string) => interpret(p, fresh({ pendingFinish: true })).effects.map((e) => e.type);

test("grader C1: a short, wordy yes still marks the meal made", () => {
  for (const p of [
    "yes mark it as made", "mark it as made", "yes thank you", "yeah sure", "sure thing", "yes go ahead",
    "yes done", "yes yes", "yes please mark it", "ok sounds good", "yep thats it", "yeah im finished", "yes i did",
  ]) {
    assert.deepEqual(types(p), ["finish"], `"${p}" should confirm`);
  }
});

test("grader C1: a yes that starts another request still doesn't", () => {
  for (const p of ["okay next step", "yeah how much feta", "sure what is step 2", "ok set a timer for 5 minutes", "yes go back", "yes not yet"]) {
    assert.ok(!types(p).includes("finish"), `"${p}" must not confirm`);
  }
});

test("grader C8: a line that is only a step number isn't a step", () => {
  const out = stepsOf(["Step 1:", "Preheat the oven.", "Step 2.", "Mix.", "1.", "Whisk.", "2)", "Fold.", "3: Bake"].join("\n"));
  assert.deepEqual(out, ["Preheat the oven.", "Mix.", "Whisk.", "Fold.", "Bake"]);
  assert.deepEqual(stepsOf("350-degree oven\n1-2 tbsp butter\n1.5 cups milk\n2:1 water to rice"), [
    "350-degree oven", "1-2 tbsp butter", "1.5 cups milk", "2:1 water to rice",
  ]);
});
