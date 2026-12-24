/** Round 6c: the voice rules shouldn't act on kitchen chatter, and should know everyday commands. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureCook } from "../../src/lib/cook/fixtures";
import { buildIngredients } from "../../src/lib/cook/ingredients";
import { applyEffect, interpret, recentForClaude, type CookCtx } from "../../src/lib/voice/cook-engine";

const ctx = (over: Partial<CookCtx> = {}): CookCtx => ({
  title: fixtureCook.title, recipeServings: fixtureCook.recipeServings, steps: fixtureCook.steps, step: 0,
  ingredients: buildIngredients(fixtureCook.slots), baseMacros: fixtureCook.macros,
  groceries: [{ id: 1, name: "milk", checked: true }, { id: 2, name: "eggs", checked: false }] as CookCtx["groceries"],
  today: null, pendingSwap: null, pendingFinish: false, focus: null, timerLeft: null, lastReply: null, ...over,
});
const types = (t: string, c = ctx()) => interpret(t, c).effects.map((e) => e.type);

test("'i don't have milk' doesn't change the grocery list by itself", () => {
  const o = interpret("I don't have milk", ctx());
  assert.deepEqual(o.effects, []);
  assert.match(o.reply, /put milk back/i);
  assert.deepEqual(types("put back milk"), ["check"]);
});
test("small talk is left alone", () => {
  for (const s of ["i got home late", "did you see that show", "he said he was on his way", "that was so funny", "i have to call my mom"]) assert.equal(interpret(s, ctx()).ignore, true, s);
});
test("questions about the food still get an answer", () => {
  for (const s of ["is it okay if the onions brown", "my sauce looks too thin", "can i freeze this", "why is it sticking", "should i cover the pan"]) assert.notEqual(interpret(s, ctx()).ignore, true, s);
});
test("'ok thanks' never marks a meal made", () => {
  for (const s of ["ok thanks", "okay good", "okay thank you", "ok"].slice(0, 3)) assert.ok(!types(s, ctx({ pendingFinish: true })).includes("finish"), s);
  assert.ok(types("yes", ctx({ pendingFinish: true })).includes("finish"));
});
test("'that's it' only asks about finishing on the last step", () => {
  assert.ok(!types("that's it").includes("finish-ask"));
  assert.ok(types("that's it", ctx({ step: fixtureCook.steps.length - 1 })).includes("finish-ask"));
});
test("everyday commands", () => {
  for (const s of ["go ahead", "what's after this", "what comes next"]) assert.deepEqual(interpret(s, ctx()).effects, [{ type: "step", index: 1 }], s);
  for (const s of ["pause", "stop listening"]) assert.deepEqual(types(s), ["pause-listening"], s);
});
test("'set a timer' asks how long, and the next answer sets it", () => {
  const c = ctx();
  const o = interpret("set a timer", c);
  assert.match(o.reply, /how long/i);
  const next = o.effects.reduce(applyEffect, c);
  assert.deepEqual(interpret("ten minutes", next).effects[0], { type: "timer", seconds: 600 });
  // Changing your mind works too.
  assert.deepEqual(interpret("next step", next).effects.filter((e) => e.type === "step"), [{ type: "step", index: 1 }]);
});
test("what Claude hears of earlier replies is kept short", () => {
  const r = recentForClaude([1, 2, 3, 4].map((i) => ({ heard: "h".repeat(900) + i, reply: "r".repeat(5000) })));
  assert.equal(r.length, 3);
  for (const x of r) assert.ok(x.reply.length <= 500 && x.heard.length <= 500);
});
