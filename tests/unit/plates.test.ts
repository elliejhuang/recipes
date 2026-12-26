import { test } from "node:test";
import assert from "node:assert/strict";
import { PLATES, plateFor } from "../../src/lib/plates";
import { turnCrop } from "../../src/lib/turn-photo";

test("a recipe keeps the plate it was dealt until one is picked", () => {
  assert.equal(plateFor({ id: 10, plate: null }), PLATES[1]);
  assert.equal(plateFor({ id: 10, plate: "petals" }), "petals");
  assert.equal(plateFor({ id: 10, plate: "gone" }), PLATES[1]);
});

test("turning a photo keeps the same spot in the circle, and four turns bring it back", () => {
  const crop = { x: 70, y: 30, zoom: 1.8 };
  assert.deepEqual(turnCrop(crop), { x: 70, y: 70, zoom: 1.8 });
  assert.deepEqual(turnCrop(turnCrop(turnCrop(turnCrop(crop)))), crop);
});
