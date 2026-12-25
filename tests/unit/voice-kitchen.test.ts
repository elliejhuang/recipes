import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIngredients } from "@/lib/cook/ingredients";
import type { CookSlot } from "@/lib/cook/types";
import { applyEffect, interpret, UNKNOWN_REPLY, type CookCtx } from "@/lib/voice/cook-engine";

/** Feedback r12: grams, conversions and replacements are what Ellie asks most. Lines are written the way their recipes are. */
const cook = (...slots: (string | string[])[]): CookCtx => ({
  title: "Bowl",
  recipeServings: 1,
  steps: ["Mix.", "Eat."],
  step: 0,
  ingredients: buildIngredients(slots.map((s) => ({ name: [s].flat()[0], options: [s].flat().map((line, i) => ({ line, selected: i === 0 })) })) as unknown as CookSlot[]),
  baseMacros: { calories: 300, proteinG: 30, fatG: 5, fiberG: 4, carbsG: 30 },
  groceries: [],
  today: null,
  pendingSwap: null,
  pendingFinish: false,
  focus: null,
  timerLeft: null,
  lastReply: null,
});
const ctx = cook(
  "60 ml liquid egg whites (1/4 cup)",
  "113 g non-fat cottage cheese (1/2 cup)",
  "30 g rolled oats (1/3 cup)",
  "6 g garlic (2 cloves), minced",
  "120 g non-fat plain Greek yogurt",
  "3 g cornstarch (1 tsp)",
  "2 clementines",
);
const table = (c: CookCtx, rows: [string, RegExp][]) => {
  for (const [q, want] of rows) assert.match(interpret(q, c).reply, want, q);
};

test("grams: the recipe's number exactly, or a fair weight", () => {
  table(ctx, [
    ["how many grams of cottage cheese", /^113 grams of/],
    ["how many grams of egg whites", /^About 6[0-3] grams/],
    ["how many grams is the clementine", /1 clementine is about 75 grams|About 150 grams/],
    ["how much is half the yogurt in grams", /^60 grams/],
    ["read me the ingredients in grams", /113 grams non-fat cottage cheese.*about 150 grams clementines/],
  ]);
  table(cook("1/2 cup cottage cheese"), [["how many grams of cottage cheese", /^About 115 grams/]]);
});

test("conversions of an ingredient use the measure in its line", () => {
  table(ctx, [
    ["how many cups of cottage cheese", /^About half a cup/],
    ["how many cups of oats", /^About a third of a cup/],
    ["how many cloves of garlic", /^2 cloves/],
    ["how many cups of cornstarch", /^Only about 1 teaspoon/],
  ]);
});

test("conversions of anything else", () => {
  table(ctx, [
    ["what is 8 ounces in grams", /\b227 grams/],
    ["how much does a cup of rice weigh", /\b185 grams/],
    ["how many grams is one egg", /\b50 grams/],
    ["how many grams is a clove of garlic", /\b3 grams/],
    ["how many grams are in a stick of butter", /\b11[0-5] grams/],
    ["how many tablespoons in a cup", /\b16 tablespoons/],
    ["what's 350 fahrenheit in celsius", /\b175 Celsius/],
    ["convert 180 celsius to fahrenheit", /\b355 Fahrenheit/],
    ["how many grams in a cup of dragon dust", new RegExp(UNKNOWN_REPLY)],
  ]);
  const asked = interpret("how much yogurt", ctx).effects.reduce(applyEffect, ctx);
  table(asked, [["what's 120 grams in cups", /yogurt is about half a cup/]]);
});

test("replacements: saved swaps are read out, everything else is a question for Claude", () => {
  const saved = cook(["120 g chicken breast", "120 g salmon", "150 g tofu"], "14 g honey (2 tsp)");
  for (const q of ["what can I use instead of the chicken", "what's a good swap for the chicken", "I'm out of chicken", "what if I don't have chicken"]) assert.match(interpret(q, saved).reply, /salmon or tofu/, q);
  assert.ok(interpret("use the salmon", saved).effects.some((e) => e.type === "swap"));
  for (const q of ["what can I use instead of honey", "I'm out of honey", "can I use maple syrup instead of honey", "can I use turkey instead of the chicken", "can I use salmon instead of the chicken", "is there an alternative to honey"]) {
    const o = interpret(q, saved);
    assert.equal(o.reply, UNKNOWN_REPLY, q);
    assert.equal(o.effects.length, 0, q);
  }
});
