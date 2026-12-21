// U17: the faded amount inside an option pill ("170 g") still meets AA (opacity ≥ 0.7 of ink/white).
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U17 option pill amounts are at least 70% opacity", async ({ page }) => {
  await page.goto(`/recipes/1?${DS}`);
  const spans = page.locator('section[aria-label="Ingredients"] button[aria-pressed] span.mr-1');
  expect(await spans.count()).toBeGreaterThan(0);
  for (const s of await spans.all()) {
    expect(parseFloat(await s.evaluate((el) => getComputedStyle(el).opacity))).toBeGreaterThanOrEqual(0.7);
  }
});
