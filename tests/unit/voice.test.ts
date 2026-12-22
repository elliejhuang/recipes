import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIngredients, describeAmount } from "@/lib/cook/ingredients";
import { fixtureCook } from "@/lib/cook/fixtures";
import { stepsOf } from "@/lib/cook/server";
import { applyEffect, interpret, type CookCtx, type Effect } from "@/lib/voice/cook-engine";
import { speakable } from "@/lib/voice/intents";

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

const types = (effects: Effect[]) => effects.map((e) => e.type);
const amounts = (effects: Effect[]) =>
  effects.flatMap((e) => (e.type === "set-amount" ? [{ id: e.id, quantity: e.quantity, unit: e.unit }] : []));
const timerSeconds = (effects: Effect[]) => effects.find((e) => e.type === "timer");

test("C1: only a plain confirmation finishes the meal", () => {
  for (const p of ["okay next step", "yeah how much feta", "sure what is step 2", "ok set a timer for 5 minutes"]) {
    const o = interpret(p, fresh({ pendingFinish: true }));
    assert.ok(!types(o.effects).includes("finish"), `"${p}" must not mark it made (${o.reply})`);
    assert.ok(types(o.effects).includes("finish-cancel"), `"${p}" drops the question`);
  }
  for (const p of ["yes", "yeah", "yes mark it", "okay", "sure", "do it", "yes please", "mark it"]) {
    const o = interpret(p, fresh({ pendingFinish: true }));
    assert.deepEqual(types(o.effects), ["finish"], `"${p}" still confirms`);
  }
  assert.deepEqual(types(interpret("no", fresh({ pendingFinish: true })).effects), ["finish-cancel"]);
});

test("C2: durations and temperatures are not amounts", () => {
  for (const p of [
    "put the chicken in the oven for 20 minutes",
    "what do i do with the chicken at 350 degrees",
    "put the chicken in the oven at 400 degrees for 25 minutes",
    "is the chicken done after 10 minutes",
    "the chicken is in for 1 hour",
  ]) {
    const o = interpret(p, fresh());
    assert.deepEqual(amounts(o.effects), [], `"${p}" must not set an amount (${o.reply})`);
  }
  const real = interpret("make the chicken 300 grams", fresh());
  assert.deepEqual(amounts(real.effects), [{ id: "chicken thighs#0", quantity: 300, unit: "g" }]);
});

test("C3: 'i have N thing' sets the amount, not the grocery list", () => {
  const eggs = interpret("i have 3 eggs", fresh());
  assert.deepEqual(amounts(eggs.effects), [{ id: "eggs#0", quantity: 3, unit: null }], eggs.reply);
  assert.ok(!types(eggs.effects).includes("check"));
  const chicken = interpret("i have 150 grams of chicken", fresh());
  assert.deepEqual(amounts(chicken.effects), [{ id: "chicken thighs#0", quantity: 150, unit: "g" }], chicken.reply);
  assert.doesNotMatch(chicken.reply, /don't see/);
  const store = interpret("i got eggs", fresh());
  assert.deepEqual(types(store.effects), ["check"]);
});

test("C4: two amounts in one sentence each go to their own ingredient", () => {
  for (const p of ["make the chicken 300 grams and the eggs 3", "set the eggs to 4 and the chicken to 300 grams"]) {
    const o = interpret(p, fresh());
    const got = Object.fromEntries(amounts(o.effects).map((a) => [a.id, a]));
    if (p.includes("eggs 3")) {
      assert.equal(got["chicken thighs#0"]?.quantity, 300, p);
      assert.equal(got["chicken thighs#0"]?.unit, "g", p);
      assert.equal(got["eggs#0"]?.quantity, 3, p);
      assert.equal(got["eggs#0"]?.unit, null, p);
    } else {
      assert.equal(got["eggs#0"]?.quantity, 4, p);
      assert.equal(got["chicken thighs#0"]?.quantity, 300, p);
      assert.equal(got["chicken thighs#0"]?.unit, "g", p);
    }
  }
});

test("C5: spoken durations become the right number of seconds", () => {
  const cases: [string, number][] = [
    ["set a timer for 8 minutes", 480],
    ["set a timer for a minute and a half", 90],
    ["set a timer for 1.5 minutes", 90],
    ["set a timer for twenty five minutes", 1500],
    ["set a timer for forty five seconds", 45],
    ["set a timer for twelve minutes", 720],
    ["set a timer for ninety seconds", 90],
    ["set a timer for 2 hours", 7200],
    ["set a timer for a half hour", 1800],
    ["set a timer for an hour and a half", 5400],
    ["set a timer for 1 hour 30 minutes", 5400],
    ["set a 30 minute timer", 1800],
  ];
  for (const [p, seconds] of cases) {
    const e = timerSeconds(interpret(p, fresh()).effects);
    assert.deepEqual(e, { type: "timer", seconds }, p);
  }
});

test("C6: a zero-length timer is refused", () => {
  for (const p of ["set a timer for 0 minutes", "set a timer for 0 seconds", "timer for zero minutes"]) {
    const o = interpret(p, fresh());
    assert.ok(!types(o.effects).includes("timer"), p);
    assert.equal(o.ok, false, p);
    assert.match(o.reply, /timer/i, p);
  }
});

test("C7: 'what was the last step' goes back one; 'back to the start' goes to step 1", () => {
  for (const p of ["what was the last step", "what was the previous step"]) {
    const o = interpret(p, fresh({ step: 3 }));
    assert.deepEqual(o.effects, [{ type: "step", index: 2 }], p);
  }
  for (const p of ["back to the start", "go back to the beginning", "back to the top"]) {
    const o = interpret(p, fresh({ step: 3 }));
    assert.deepEqual(o.effects, [{ type: "step", index: 0 }], p);
  }
  assert.deepEqual(interpret("go to the last step", fresh()).effects, [{ type: "step", index: 4 }]);
  assert.deepEqual(interpret("back", fresh({ step: 2 })).effects, [{ type: "step", index: 1 }]);
});

test("C8: stepsOf keeps numbers that belong to the sentence", () => {
  const out = stepsOf(
    ["1. Mix the flour", "2) Stir well", "Step 3: Bake", "4 - Serve", "350-degree oven for 20 minutes", "1-2 tbsp butter, melted", "1.5 cups milk"].join("\n"),
  );
  assert.deepEqual(out, [
    "Mix the flour",
    "Stir well",
    "Bake",
    "Serve",
    "350-degree oven for 20 minutes",
    "1-2 tbsp butter, melted",
    "1.5 cups milk",
  ]);
});

test("C9: more ordinals, skip, and 0/0", () => {
  assert.deepEqual(interpret("fifth step", fresh()).effects, [{ type: "step", index: 4 }]);
  assert.deepEqual(interpret("what is the fourth step", fresh()).effects, [{ type: "step", index: 3 }]);
  const six = interpret("sixth step", fresh());
  assert.match(six.reply, /only 5 steps/);
  assert.equal(six.ok, false);
  for (const p of ["skip", "skip this step", "skip it"]) {
    assert.deepEqual(interpret(p, fresh()).effects, [{ type: "step", index: 1 }], p);
  }
  for (const p of ["got 0/0", "i got 0/0 eggs", "make the eggs 1/0"]) {
    const o = interpret(p, fresh());
    assert.doesNotMatch(o.reply, /NaN|Infinity/, p);
    for (const e of o.effects) if (e.type === "set-amount") assert.ok(Number.isFinite(e.quantity), p);
  }
});

test("A6: kilograms are spoken as kilograms", () => {
  assert.equal(speakable(1, "kilograms"), "1 kilogram");
  assert.equal(speakable(1.5, "kilograms"), "1.5 kilograms");
  const [flour] = buildIngredients([{ name: "flour", options: [{ line: "1 kg flour", selected: true }] }]);
  const a = describeAmount(flour);
  assert.doesNotMatch(a.spoken, /or 1 gram\b/);
  assert.match(a.spoken, /1 kilogram$/);
  const [two] = buildIngredients([{ name: "flour", options: [{ line: "2 kg flour", selected: true }] }]);
  assert.match(describeAmount(two).spoken, /2 kilograms$/);
  assert.equal(speakable(150, "grams"), "150 grams");
  void applyEffect;
});
