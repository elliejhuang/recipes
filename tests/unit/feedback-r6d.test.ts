/** Round 6d: what the separate grader found in round 6 on 2026-12-23 (overnight/grade-r6.md). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureCook } from "../../src/lib/cook/fixtures";
import { buildIngredients } from "../../src/lib/cook/ingredients";
import * as slots from "../../src/lib/slots";
import { interpret, type CookCtx } from "../../src/lib/voice/cook-engine";
import { parseDuration } from "../../src/lib/voice/intents";

const ctx = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title, recipeServings: 2, steps: fixtureCook.steps, step: 0, ingredients: buildIngredients(fixtureCook.slots),
  baseMacros: fixtureCook.macros, groceries: fixtureCook.groceries, today: null, pendingSwap: null, pendingFinish: false, focus: null, timerLeft: null, lastReply: null, ...over,
});

test("bug 1: a cooking problem said plainly is never ignored", () => {
  for (const s of [
    "the middle is still pink", "it caught fire", "my smoke alarm is going off", "i added too much cumin", "i forgot to add the lemon", "it curdled",
    "too much vinegar", "my kid is allergic to nuts", "has it been long enough", "if i double it how long", "im confused", "there are lumps in it", "it looks weird",
    "they are still pink", "we are allergic to dairy", "i cut my finger", "i dont have a lid",
  ]) assert.notEqual(interpret(s, ctx()).ignore, true, s);
});
test("bug 2: 'i just got home with eggs' still checks the eggs off", () => {
  assert.deepEqual(interpret("i just got home with eggs", ctx()).effects.map((e) => e.type), ["check"]);
});
test("bug 4: half an hour is thirty minutes", () => {
  for (const [s, n] of [["half an hour", 1800], ["half a minute", 30], ["an hour", 3600], ["an hour and a half", 5400], ["a minute and a half", 90], ["two and a half minutes", 150]] as const) assert.equal(parseDuration(s), n, s);
});
test("bug 5: asking about a timer isn't setting one", () => {
  for (const s of ["do i need a timer for this", "should i set a timer", "did i set a timer"]) assert.doesNotMatch(interpret(s, ctx()).reply, /how long\?/i, s);
  for (const s of ["set a timer", "can you set a timer", "start a timer please", "timer", "i need a timer"]) assert.match(interpret(s, ctx()).reply, /how long\?/i, s);
});
test("bug 3: tapping one of two chosen options never drops the other by surprise", () => {
  const o = (id: number, selected: boolean) => ({ id, selected });
  assert.deepEqual(slots.afterTap([o(1, true), o(2, false)], 2), [2]); // one chosen: the tap replaces it
  assert.deepEqual(slots.afterTap([o(1, true), o(2, false)], 1), [1]);
  assert.deepEqual(slots.afterTap([o(1, true), o(2, true), o(3, false)], 3), [1, 2, 3]); // several chosen: each tap is its own on or off
  assert.deepEqual(slots.afterTap([o(1, true), o(2, true)], 1), [2]);
});
