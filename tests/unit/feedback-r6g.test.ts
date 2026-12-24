/** Round 6g: what the second separate grader found in rounds 6d to 6f on 2026-12-23. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureCook } from "../../src/lib/cook/fixtures";
import { buildIngredients } from "../../src/lib/cook/ingredients";
import { amountLast } from "../../src/lib/parse-ingredient";
import { applyEffect, interpret, type CookCtx } from "../../src/lib/voice/cook-engine";
import { parseDuration } from "../../src/lib/voice/intents";

const ctx = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title, recipeServings: 2, steps: fixtureCook.steps, step: 0, ingredients: buildIngredients(fixtureCook.slots),
  baseMacros: fixtureCook.macros, groceries: fixtureCook.groceries, today: null, pendingSwap: null, pendingFinish: false, focus: null, timerLeft: null, lastReply: null, ...over,
});
const say = (s: string, c: CookCtx = ctx()) => interpret(s, c).effects.reduce(applyEffect, c);
const amounts = (c: CookCtx) => c.ingredients.map((i) => i.quantity);
const asked = () => say("how much chicken");

test("every ordinary way to ask for four servings scales the whole recipe", () => {
  for (const s of ["make it 4 servings please", "make it four servings instead", "make it for four", "make it for 4 people", "make it serve 4", "can you make this for four people",
    "i want 4 servings", "scale it to 4 servings", "make 4 servings", "double the recipe please", "can you double the recipe for me", "make double the recipe", "i want to make 4 servings of this", "were cooking for 4 people"]) {
    const c = say(s, asked());
    assert.equal(c.recipeServings, 4, s);
    assert.deepEqual(amounts(c), amounts(ctx()).map((q) => (q === null ? null : q * 2)), s);
  }
});
test("'make it for one person' halves a recipe for two", () => {
  for (const s of ["make it for one person", "make it serve one"]) assert.equal(say(s, asked()).recipeServings, 1, s);
});
test("asking, refusing or describing never changes an amount", () => {
  for (const s of ["should i make it for 4 people", "i do not want 4 servings", "i dont want 4 servings", "don't double the recipe", "did i double the recipe", "should i double the recipe",
    "what if i double the recipe", "half the recipe is burnt", "make it 4 servings of rice", "if i make 4 servings how long does it take", "should i double the chicken", "don't double the chicken", "make it for my 4 roommates", "make it for 4 of us"]) {
    const c = say(s, asked());
    assert.equal(c.recipeServings, 2, s);
    assert.deepEqual(amounts(c), amounts(ctx()), s);
  }
});
test("a swap after doubling is doubled too", () => {
  const swapFor = (c: CookCtx) => {
    const ing = c.ingredients.find((i) => i.options.length > 1)!;
    const line = ing.options.find((o) => o !== ing.base)!;
    return applyEffect(c, { type: "swap", id: ing.id, line }).ingredients.find((i) => i.id === ing.id)!.quantity!;
  };
  assert.equal(swapFor(say("double the recipe")), swapFor(ctx()) * 2);
  const c = say("double the recipe");
  for (const i of c.ingredients) assert.ok(i.options.includes(i.base), i.name);
});
test("a problem that starts like small talk is still heard", () => {
  for (const s of ["i just got back and its boiling over", "i have to leave it for 10 minutes", "i need to leave it in longer", "i had to go without butter", "how are you supposed to fold it",
    "how was it supposed to look"]) assert.notEqual(interpret(s, ctx()).ignore, true, s);
  for (const s of ["i got home late", "i have to call my mom", "how was your day", "how are you", "i have to go now"]) assert.equal(interpret(s, ctx()).ignore, true, s);
});
test("'how many servings' only answers about this recipe", () => {
  for (const s of ["how many servings of vegetables do i need", "how many people are coming"]) assert.doesNotMatch(interpret(s, ctx()).reply, /makes 2 servings/, s);
  for (const s of ["how many servings", "how many servings does it make", "how many people does this feed"]) assert.match(interpret(s, ctx()).reply, /makes 2 servings/, s);
});
test("quarters of an hour", () => {
  assert.equal(parseDuration("a quarter of an hour"), 900);
  assert.equal(parseDuration("quarter of an hour"), 900);
  assert.equal(parseDuration("an hour and a quarter"), 4500);
  assert.equal(parseDuration("three quarters of an hour"), 2700);
  assert.equal(parseDuration("two and a quarter hours"), 8100);
  assert.equal(parseDuration("an hour and a half"), 5400);
});
test("an amount typed last is only an amount when it really is one", () => {
  assert.equal(amountLast("basmati rice, 2 kg"), "2 kg basmati rice");
  assert.equal(amountLast("cucumber, 2"), "2 cucumber");
  for (const s of ["2 cans tomatoes, 28 oz", "milk, 2%", "flour, 00", "bread, 2nd loaf", "limes, for the tacos", "eggs"]) assert.equal(amountLast(s), s);
});
