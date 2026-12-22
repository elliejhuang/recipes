// A13: amounts under ¼ cup are said in spoons, never as "0.06 cup" or "0.48 tsp".
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMeasure } from "../../src/lib/units";

test("A13 small volumes step down to spoons with kitchen fractions", () => {
  assert.equal(formatMeasure(0.0625, "cup"), "1 tbsp");
  assert.equal(formatMeasure(0.02, "cup"), "1 tsp");
  assert.equal(formatMeasure(0.01, "cup"), "½ tsp");
  assert.equal(formatMeasure(0.3, "tsp"), "¼ tsp");
  const tenth = formatMeasure(0.1, "cup");
  assert.match(tenth, /tbsp/);
  assert.doesNotMatch(tenth, /0\./);
});

test("A13 ordinary measures are unchanged", () => {
  assert.equal(formatMeasure(0.25, "cup"), "¼ cup");
  assert.equal(formatMeasure(1.5, "tsp"), "1½ tsp");
  assert.equal(formatMeasure(2, "tbsp"), "2 tbsp");
  assert.equal(formatMeasure(200, "g"), "200 g");
});
