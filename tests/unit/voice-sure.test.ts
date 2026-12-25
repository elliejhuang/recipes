import assert from "node:assert/strict";
import { test } from "node:test";
import { buildIngredients } from "@/lib/cook/ingredients";
import type { CookSlot } from "@/lib/cook/types";
import { interpret, isSettled, isUnfinished, UNKNOWN_REPLY, type CookCtx } from "@/lib/voice/cook-engine";

/** Feedback of Dec 25: the number asked for first, no built-in answer unless it's sure, no answers to half a sentence. */
const cook = (...lines: string[]): CookCtx => ({
  title: "Greek chicken bowl",
  recipeServings: 2,
  steps: ["Season the chicken.", "Bake 20 minutes.", "Eat."],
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
const ctx = cook("1 cup plain Greek yogurt", "200 g chicken breast", "1 tbsp olive oil", "2 eggs", "salt, to taste", "1/2 cup cottage cheese (113 g)");
const ask = (q: string, c = ctx) => interpret(q, c).reply;

test("the number comes first, in the unit asked for", () => {
  for (const q of [
    "How many grams of yogurt do I need?",
    "how many grams in a cup of plain greek yogurt",
    "how many grams is 1 cup of plain greek yogurt",
    "Convert the yogurt to grams.",
    "how much yogurt",
    "how much yogurt in grams",
  ]) assert.match(ask(q), /^245 grams\b/, q);
  const units: [string, RegExp][] = [
    ["how many cups of yogurt", /^1 cup\b/],
    ["how many ounces of chicken", /^7\.1 ounces\b/],
    ["how many teaspoons of oil", /^3 teaspoons\b/],
    ["how many milliliters of oil", /^15 milliliters\b/],
    ["how many pounds of chicken", /^0\.4 pounds\b/],
    ["what is 8 ounces in grams", /^227 grams\b/],
    ["how many grams is one egg", /^50 grams\b/],
  ];
  for (const [q, want] of units) assert.match(ask(q), want, q);
});

test("every ingredient converts to grams, ounces and its own unit with the number first", () => {
  for (const i of ctx.ingredients.filter((x) => x.quantity !== null))
    for (const unit of ["grams", "ounces"]) assert.match(ask(`convert the ${i.name} to ${unit}`), new RegExp(`^[\\d.]+ ${unit}\\b`), `${i.name} in ${unit}`);
});

test("grams the recipe gives are used as written, not worked out or rounded", () => {
  for (const q of ["how much cottage cheese", "how many grams of cottage cheese", "convert the cottage cheese to grams"]) assert.match(ask(q), /^113 grams/, q);
  assert.match(ask("how much feta", cook("113 g feta")), /^113 grams/);
  assert.match(ask("how much yogurt", cook("1 Oikos Pro vanilla yogurt cup (150 g)")), /150 grams/);
});

test("asking for cups isn't asking for the ingredient with cup in its name", () => {
  assert.match(ask("how much yogurt in cups", cook("1 cup plain Greek yogurt", "1 Oikos Pro vanilla yogurt cup (150 g)")), /^1 cup of plain greek yogurt/);
});

test("a question the rules only half match goes to Claude, and changes nothing", () => {
  for (const q of [
    "What seasonings should I add to this?",
    "Do I really need oil?",
    "how much oil is too much",
    "how much salt should I add",
    "what are the eggs for",
    "what is a good side for the chicken",
    "what is the best way to cook the chicken",
    "how much longer should the chicken cook",
    "how many eggs can I leave out",
    "how many calories does the yogurt add",
    "what's a good protein to add",
    "is the last step necessary",
    "can I skip the last step",
    "does the next step need the oven",
    "why do I repeat step 1",
    "next time I should use 3 eggs",
  ]) {
    const o = interpret(q, ctx);
    assert.equal(o.reply, UNKNOWN_REPLY, q);
    assert.equal(o.effects.length, 0, q);
    assert.equal(isSettled(q, ctx), false, q);
  }
});

test("plain questions still get the built-in answer", () => {
  const plain: [string, RegExp][] = [
    ["okay so how many grams of yogurt do I need for this", /^245 grams/],
    ["hey how much oil should I add", /tablespoon/],
    ["what's the next step", /^Step 2/],
    ["sure what is step 2", /^Step 2/],
    ["can you read that step again please", /^Step 1/],
    ["how many calories is this", /300 calories/],
    ["how much protein is in one serving", /30 grams of protein/],
    ["what ingredients do I need", /^You need/],
  ];
  for (const [q, want] of plain) assert.match(ask(q), want, q);
});

test("an amount the rules weren't sure of is kept for when Claude can't be reached", () => {
  assert.match(interpret("how much oil is too much", ctx).guess ?? "", /olive oil/);
  assert.equal(interpret("is the last step necessary", ctx).guess, undefined);
});

test("half a sentence is told from a whole one", () => {
  for (const q of ["how much yogurt in", "how many grams of", "convert the", "how much", "what's 120 grams in", "set a timer for"]) assert.equal(isUnfinished(q), true, q);
  for (const q of ["how much yogurt in grams", "how much yogurt", "what are the eggs for", "what can I serve this with", "next", "is it done"]) assert.equal(isUnfinished(q), false, q);
  // "How much yogurt" may go on ("in grams"), so a short pause isn't enough.
  assert.equal(isSettled("how much yogurt", ctx), false);
  assert.equal(isSettled("how many grams of yogurt", ctx), true);
});
