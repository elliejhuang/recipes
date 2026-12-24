import { test } from "node:test";
import assert from "node:assert/strict";
import { keepFull, zoomAt } from "../../src/lib/photo-crop";

const wide = { width: 800, height: 400 };
test("the circle always stays full of photo", () => {
  assert.deepEqual(keepFull(wide, { x: 9, y: 9, zoom: 1 }), { x: 0.5, y: 0, zoom: 1 });
  assert.deepEqual(keepFull(wide, { x: -9, y: -9, zoom: 9 }), { x: -2.5, y: -1, zoom: 3 });
});
test("zooming keeps the point under the fingers in place", () => {
  const at = { x: 0.2, y: 0.1 };
  const c = zoomAt(wide, { x: 0, y: 0, zoom: 1 }, 2, at);
  assert.deepEqual(c, { x: -0.2, y: -0.1, zoom: 2 });
});
