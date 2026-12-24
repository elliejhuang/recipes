/** Round 6h: what the second separate grader left open (overnight/grade-r6-2.md). Ellie: "Fix them". */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureCook } from "../../src/lib/cook/fixtures";
import { buildIngredients, describeAmount } from "../../src/lib/cook/ingredients";
import { groceryFromText } from "../../src/lib/parse-ingredient";
import { applyEffect, interpret, restoreIngredients, UNKNOWN_REPLY, type CookCtx } from "../../src/lib/voice/cook-engine";

const slots = [...fixtureCook.slots, ...["1/3 cup milk", "1 pound carrots", "1/8 tsp cayenne", "1 can beans, rinsed"].map((line) => ({ name: line, options: [{ line, selected: true }] }))];
const ctx = (): CookCtx => ({
  title: fixtureCook.title, recipeServings: 2, steps: fixtureCook.steps, step: 0, ingredients: buildIngredients(slots),
  baseMacros: fixtureCook.macros, groceries: fixtureCook.groceries, today: null, pendingSwap: null, pendingFinish: false, focus: null, timerLeft: null, lastReply: null,
});
const say = (s: string, c: CookCtx = ctx()) => interpret(s, c).effects.reduce(applyEffect, c);
const after = (...lines: string[]) => lines.reduce((c, s) => say(s, c), ctx());
const amounts = (c: CookCtx) => c.ingredients.map((i) => `${i.quantity} ${i.unit}`);

test("asking about an amount, or refusing one, changes nothing", () => {
  const asked = say("how much chicken");
  for (const s of ["no don't double it", "no, don't double the chicken", "i didn't double the chicken", "how long if i double the chicken", "why did you double the chicken", "is it ok to double the chicken",
    "can i double the chicken", "could i double the garlic", "maybe i should double the garlic", "what happens if i double the garlic", "will it work if i use 3 eggs", "can i use 3 eggs", "i don't want 3 eggs",
    "please don't use 3 eggs", "half the chicken is burnt", "i dropped half the spinach", "cut the chicken in half", "can i double the recipe", "is it ok to double the recipe"]) {
    const o = interpret(s, asked);
    assert.deepEqual(amounts(o.effects.reduce(applyEffect, asked)), amounts(ctx()), s);
    assert.equal(o.reply, UNKNOWN_REPLY, `${s}: goes to Claude`);
  }
});
test("real requests still work", () => {
  const q = (c: CookCtx, name: RegExp) => c.ingredients.find((i) => name.test(i.name))!.quantity;
  const asked = say("how much chicken");
  for (const s of ["double the chicken", "ok double the chicken", "can you double the chicken", "no double it", "actually double the chicken please", "make it 400 grams", "make the chicken 400 grams"])
    assert.equal(q(say(s, asked), /chicken/i), 400, s);
  for (const s of ["halve the chicken", "use half the chicken", "half the chicken", "i only have half the chicken"]) assert.equal(q(say(s), /chicken/i), 100, s);
  for (const s of ["use 3 eggs", "i have 3 eggs", "can you make it 3 eggs", "the eggs are 3"]) assert.equal(q(say(s), /egg/i), 3, s);
});
test("more ways to resize the whole recipe", () => {
  for (const s of ["4 servings", "for 4 people", "set servings to 4", "set the servings to 4", "change the servings to 4", "make it 4 servings ok"]) assert.equal(say(s).recipeServings, 4, s);
  for (const s of ["cut the recipe in half", "cut everything in half", "can you cut the recipe in half"]) assert.equal(say(s).recipeServings, 1, s);
});
test("resizing and coming back leaves the recipe exactly as written, with no 'was'", () => {
  for (const steps of [["double the recipe", "halve the recipe"], ["halve the recipe", "double the recipe"], ["make it 3 servings", "make it 2 servings"], ["make it 6 servings", "make it 5 servings", "make it 2 servings"]])
    assert.deepEqual(after(...steps).ingredients, ctx().ingredients, steps.join(", "));
  for (const n of [1, 3, 4, 7])
    for (const i of after(`make it ${n} servings`).ingredients) {
      assert.deepEqual([i.line, i.quantity, i.unit], [i.original.line, i.original.quantity, i.original.unit], `${i.name} at ${n}`);
      assert.ok(i.options.includes(i.base), i.name);
    }
});
test("a changed amount and a swap both survive resizing", () => {
  const back = after("make the chicken 300 grams", "double the recipe", "halve the recipe").ingredients[0];
  assert.equal(back.quantity, 300);
  assert.equal(describeAmount(back).primary, "300 g");
  const c = applyEffect(ctx(), { type: "swap", id: ctx().ingredients[1].id, line: "1 cup brown rice" });
  assert.equal(say("double the recipe", c).ingredients[1].quantity, 2);
  assert.equal(say("halve the recipe", say("double the recipe", c)).ingredients[1].line, "1 cup brown rice");
});
test("changed amounts are still there after leaving and coming back, resized or not", () => {
  for (const steps of [[], ["double the recipe", "halve the recipe"], ["make it 3 servings", "make it 2 servings"], ["double the recipe"], ["make it 3 servings"]]) {
    let c = after(...steps);
    for (const i of c.ingredients) if (i.quantity !== null) c = applyEffect(c, { type: "set-amount", id: i.id, quantity: i.quantity + 1, unit: i.unit });
    const kept = JSON.parse(JSON.stringify(c.ingredients)) as typeof c.ingredients;
    const scale = c.recipeServings / 2;
    const fresh = scale === 1 ? ctx() : applyEffect(ctx(), { type: "scale", factor: scale });
    assert.deepEqual(amounts({ ...fresh, ingredients: restoreIngredients(fresh.ingredients, kept) }), amounts(c), steps.join(", ") || "not resized");
  }
});
test("an ingredient edited in the recipe since comes back as the recipe says", () => {
  const kept = after("make the chicken 300 grams").ingredients;
  const edited = buildIngredients(slots.map((s, n) => (n ? s : { ...s, options: [{ line: "250 g chicken thighs", selected: true }] })));
  assert.equal(restoreIngredients(edited, kept)[0].quantity, 250);
});
test("a grocery keeps every word typed", () => {
  const g = (t: string) => { const r = groceryFromText(t); return [r.quantity, r.unit, r.name]; };
  assert.deepEqual(g("eggs, 1 dozen"), [null, null, "eggs, 1 dozen"]);
  assert.deepEqual(g("milk, 2%"), [null, null, "milk, 2%"]);
  assert.deepEqual(g("yogurt, 2 tubs"), [null, null, "yogurt, 2 tubs"]);
  assert.deepEqual(g("chicken, 2 lb, boneless"), [2, "lb", "chicken, boneless"]);
  assert.deepEqual(g("rice, 2 kg."), [2, "kg", "rice"]);
  assert.deepEqual(g("basmati rice, 2 kg"), [2, "kg", "basmati rice"]);
  assert.deepEqual(g("2 cups of flour"), [2, "cup", "flour"]);
  assert.deepEqual(g("1 onion, finely diced"), [1, null, "onion, finely diced"]);
  assert.deepEqual(g("limes, for the tacos"), [null, null, "limes, for the tacos"]);
  assert.deepEqual(g("6 eggs"), [6, null, "eggs"]);
  for (const t of ["2 (14.5 oz) cans tomatoes", "2 medium cloves garlic", "fresh basil", "1 lb. 2 oz. potatoes, peeled"]) {
    const all = groceryFromText(t);
    for (const w of ["14.5", "tomatoes", "medium", "garlic", "fresh", "basil", "potatoes", "peeled"]) if (t.includes(w)) assert.ok(all.name.includes(w), `${t}: ${w}`);
  }
});
