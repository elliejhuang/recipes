import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIngredients } from "@/lib/cook/ingredients";
import type { CookSlot } from "@/lib/cook/types";
import { applyEffect, interpret, isSettled, UNKNOWN_REPLY, type CookCtx } from "@/lib/voice/cook-engine";

/** Feedback r12: "I asked how many grams was the yogurt, and it just kept replying like the cups of yogurt I needed." */
const cook = (...lines: string[]): CookCtx => ({
  title: "Bowl",
  recipeServings: 1,
  steps: ["Mix.", "Eat."],
  step: 0,
  ingredients: buildIngredients(lines.map((line) => ({ name: line, options: [{ line, selected: true }] })) as unknown as CookSlot[]),
  baseMacros: { calories: 300, proteinG: 30, fatG: 5, fiberG: 4, carbsG: 30 },
  groceries: [],
  today: null,
  pendingSwap: null,
  pendingFinish: false,
  focus: null,
  timerLeft: null,
  lastReply: null,
});
const ask = (ctx: CookCtx, q: string) => interpret(q, ctx).reply;

test("a cup of yogurt with its weight in brackets answers in grams", () => {
  const ctx = cook("1 Oikos Pro vanilla yogurt cup (150 g)", "40 g oats");
  for (const q of ["how many grams is the yogurt", "how many grams was the yogurt", "how much yogurt in grams", "convert the yogurt to grams", "yogurt grams", "how many grams of yoghurt"]) {
    assert.match(ask(ctx, q), /\b150 grams\b/, q);
  }
});

test("the unit asked for is the only one in the answer", () => {
  assert.equal(ask(cook("1 cup Greek yogurt"), "how many grams is the yogurt"), "245 grams of greek yogurt.");
  assert.match(ask(cook("1/4 cup oikos"), "how many grams of oikos"), /^61 grams/);
  assert.match(ask(cook("170 g Greek yogurt"), "how many cups of yogurt"), /cup/);
  assert.match(ask(cook("170 g Greek yogurt"), "how many ounces of yogurt"), /^6 ounces/);
  assert.match(ask(cook("2 pitas (150 g)"), "how many grams are the pitas"), /\b150 grams\b/);
  assert.match(ask(cook("2 cans black beans (15 oz each)"), "how many ounces of black beans"), /\b30 ounces\b/);
});

test("a changed amount keeps the weight from the recipe's words", () => {
  let ctx = cook("1 Oikos Pro vanilla yogurt cup (150 g)");
  for (const e of interpret("double the yogurt", ctx).effects) ctx = applyEffect(ctx, e);
  assert.match(ask(ctx, "how many grams of yogurt"), /\b300 grams\b/);
});

test("'no, in grams' is about the ingredient just asked for", () => {
  let ctx = cook("1 cup Greek yogurt", "1/2 cup oats");
  for (const e of interpret("how much yogurt", ctx).effects) ctx = applyEffect(ctx, e);
  for (const q of ["in grams", "no in grams", "I said grams", "how many grams", "grams", "how many grams is that"]) assert.match(ask(ctx, q), /245 grams/, q);
  assert.equal(ask(cook("1 cup Greek yogurt"), "how many grams"), UNKNOWN_REPLY);
});

test("a weight nobody knows goes to Claude, never back as the recipe's own unit", () => {
  assert.equal(ask(cook("1 cup dragon dust"), "how many grams of dragon dust"), UNKNOWN_REPLY);
  assert.equal(ask(cook("1 cup Greek yogurt"), "how many grams of protein are in the greek yogurt"), UNKNOWN_REPLY);
});

test("a short pause is enough after a whole question, not after a half one or a change", () => {
  const ctx = { ...cook("1 cup Greek yogurt", "200 g chicken"), focus: "1 cup Greek yogurt#0" };
  for (const q of ["next", "how many grams is the yogurt", "how much chicken in grams", "repeat that"]) assert.equal(isSettled(q, ctx), true, q);
  for (const q of ["how many grams", "how much", "how much chicken", "how much chicken in", "make the chicken 300", "set a timer", "set a timer for 5 minutes", "is it okay if it browns", "um"]) assert.equal(isSettled(q, ctx), false, q);
});
