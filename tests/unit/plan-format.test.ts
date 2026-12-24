import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWeek } from "@/lib/plan/format";

const meal = (over: Record<string, unknown> = {}) => ({
  id: "mon-dinner", date: "2026-12-21", period: "dinner", title: "Chicken and broccoli", servings: 2, minutes: 25,
  ingredients: ["300 g chicken breast"], steps: ["Sear."],
  macros: { calories: 460, protein_g: 37, carbs_g: 20, fat_g: 16, fiber_g: 7 }, ...over,
});
const week = (over: Record<string, unknown> = {}, meals: unknown[] = [meal()]) =>
  "```json\n" + JSON.stringify({ format: "recipe-box/week@1", week_of: "2026-12-21", meals, ...over }) + "\n```";

const errorsOf = (raw: string) => {
  const r = parseWeek(raw);
  return r.ok ? [] : r.errors;
};

test("B1: a missing (null) required macro is an error, not 0", () => {
  const errs = errorsOf(week({}, [meal({ macros: { calories: 460, protein_g: null, fat_g: 16 } })]));
  assert.ok(errs.some((e) => /protein_g/.test(e)), `expected a protein_g error, got ${JSON.stringify(errs)}`);
});

test("B1: an empty-string calories is an error, not 0", () => {
  const errs = errorsOf(week({}, [meal({ macros: { calories: "", protein_g: 37, fat_g: 16 } })]));
  assert.ok(errs.some((e) => /calories/.test(e)), JSON.stringify(errs));
});

test("B1: servings null is an error, not 0", () => {
  const errs = errorsOf(week({}, [meal({ servings: null })]));
  assert.ok(errs.some((e) => /servings/.test(e)), JSON.stringify(errs));
});

test("B1: servings 0 or negative calories are rejected", () => {
  assert.ok(errorsOf(week({}, [meal({ servings: 0 })])).some((e) => /servings/.test(e)));
  assert.ok(errorsOf(week({}, [meal({ macros: { calories: -500, protein_g: 37, fat_g: 16 } })])).some((e) => /calories/.test(e)));
});

test("B1: a null calorie target means no target, not a target of 0", () => {
  const r = parseWeek(week({ targets: { calories: null, protein_g: 140 } }));
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.week.targets.calories, undefined);
  assert.equal(r.week.targets.protein_g, 140);
});

test("B1: numeric strings and omitted optional fields still parse", () => {
  const r = parseWeek(week({}, [meal({ servings: "2", macros: { calories: "460", protein_g: 37, fat_g: 16, fiber_g: null } })]));
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.week.meals[0].servings, 2);
  assert.equal(r.week.meals[0].macros.calories, 460);
  const noServings = parseWeek(week({}, [meal({ servings: undefined })]));
  assert.ok(noServings.ok);
  assert.equal(noServings.week.meals[0].servings, 1);
});

test("B2: an impossible date is a parse error, not a database error later", () => {
  assert.ok(errorsOf(week({ week_of: "2026-02-31" })).some((e) => /week_of/.test(e)));
  assert.ok(errorsOf(week({}, [meal({ date: "2026-13-45" })])).some((e) => /date/.test(e)));
});

test("B2: a meal outside the week, or a week_of that isn't Monday, is warned about", () => {
  const far = parseWeek(week({}, [meal({ date: "2027-03-01" })]));
  assert.ok(far.ok);
  assert.ok(far.warnings.some((w) => /Chicken and broccoli/.test(w) && /outside/.test(w)), JSON.stringify(far.warnings));
  const wed = parseWeek(week({ week_of: "2026-12-23" }, [meal({ date: "2026-12-23" })]));
  assert.ok(wed.ok);
  assert.ok(wed.warnings.some((w) => /Monday/.test(w)), JSON.stringify(wed.warnings));
  // r7: a reply with no grocery list is warned about, so a clean week has one.
  const fine = parseWeek(week({ groceries: [{ aisle: "Pantry", item: "rice", amount: "200 g" }] }));
  assert.ok(fine.ok);
  assert.deepEqual(fine.warnings, []);
});

test("B3: an ingredient object with no item says what's missing", () => {
  const errs = errorsOf(week({}, [meal({ ingredients: [{ amount: "1" }] })]));
  assert.ok(errs.length > 0);
  assert.ok(errs.every((e) => !/Invalid input$/.test(e)), JSON.stringify(errs));
  assert.ok(errs.some((e) => /item/.test(e)), JSON.stringify(errs));
});

test("B3: three meals sharing one id give one warning, not two copies", () => {
  const r = parseWeek(week({}, [meal(), meal({ title: "B" }), meal({ title: "C" })]));
  assert.ok(r.ok);
  assert.equal(new Set(r.warnings).size, r.warnings.length, JSON.stringify(r.warnings));
});
