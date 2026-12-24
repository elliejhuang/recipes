/** Round 6e: clear bugs the personas hit on 2026-12-23 (overnight/ideas/personas). Voice half. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureCook } from "../../src/lib/cook/fixtures";
import { buildIngredients, computeMacros } from "../../src/lib/cook/ingredients";
import { applyEffect, interpret, type CookCtx } from "../../src/lib/voice/cook-engine";

const ctx = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title, recipeServings: 2, steps: fixtureCook.steps, step: 0, ingredients: buildIngredients(fixtureCook.slots),
  baseMacros: fixtureCook.macros, groceries: fixtureCook.groceries, today: null, pendingSwap: null, pendingFinish: false, focus: null, timerLeft: null, lastReply: null, ...over,
});
const say = (s: string, c: CookCtx) => {
  const out = interpret(s, c);
  return { ...out, ctx: out.effects.reduce(applyEffect, c) };
};
const amounts = (c: CookCtx) => c.ingredients.map((i) => i.quantity);
const times = (c: CookCtx, f: number) => amounts(c).map((q) => (q === null ? null : q * f));

test("'make it four servings' after asking about the chicken scales the whole recipe, never the chicken to 4 grams", () => {
  const asked = say("how much chicken", ctx()).ctx;
  assert.notEqual(asked.focus, null);
  const r = say("make it four servings", asked);
  assert.deepEqual(amounts(r.ctx), times(ctx(), 2));
  assert.equal(r.ctx.recipeServings, 4);
  assert.match(r.reply, /4 servings/);
});
test("a scaled recipe is still the same food per serving", () => {
  const c = say("make it four servings", ctx()).ctx;
  assert.deepEqual(computeMacros(c.baseMacros, c.ingredients, c.recipeServings), computeMacros(ctx().baseMacros, ctx().ingredients, 2));
});
test("double and halve the recipe, and back again", () => {
  for (const s of ["double the recipe", "can you double the whole recipe", "double everything"]) assert.deepEqual(amounts(say(s, ctx()).ctx), times(ctx(), 2), s);
  assert.deepEqual(amounts(say("halve the recipe", ctx()).ctx), times(ctx(), 0.5));
  const back = say("make it two servings", say("double the recipe", ctx()).ctx).ctx;
  assert.deepEqual(amounts(back), amounts(ctx()));
});
test("an amount she changed herself is scaled with the rest", () => {
  const c = say("make the chicken 200 grams", ctx()).ctx;
  assert.deepEqual(amounts(say("double the recipe", c).ctx), times(c, 2));
});
test("one ingredient can still be doubled alone, and set by number", () => {
  const c = say("double the chicken", ctx()).ctx;
  assert.equal(amounts(c).filter((q, i) => q !== amounts(ctx())[i]).length, 1);
  assert.equal(c.recipeServings, 2);
});
test("'how many servings is this' answers with servings, whatever was asked before", () => {
  const asked = say("how much chicken", ctx()).ctx;
  for (const s of ["how many servings is this", "how many servings does this make", "how many people does this serve"]) {
    const r = say(s, asked);
    assert.match(r.reply, /2 servings/, s);
    assert.deepEqual(r.effects, [], s);
  }
});
test("nonsense servings are refused, not applied", () => {
  for (const s of ["make it zero servings", "make it 500 servings"]) assert.deepEqual(amounts(say(s, ctx()).ctx), amounts(ctx()), s);
});
test("'how long is left' reads the timer", () => {
  for (const s of ["how long is left", "how long left", "how much longer", "how much time is left"]) assert.match(interpret(s, ctx({ timerLeft: 600 })).reply, /10 minutes left/, s);
});
