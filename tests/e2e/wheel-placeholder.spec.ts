// U14: a recipe with no photo shows a readable initial on the wheel, not a 1.8:1 grey ghost.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U14 wheel placeholder initial is readable large text", async ({ page }) => {
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.locator('[role="option"]').first()).toBeVisible();
  const initials = page.locator('[role="option"] > span');
  expect(await initials.count()).toBeGreaterThan(0);
  for (const s of await initials.all()) {
    const { color, size, weight } = await s.evaluate((el) => {
      const c = getComputedStyle(el);
      return { color: c.color, size: parseFloat(c.fontSize), weight: parseInt(c.fontWeight, 10) };
    });
    expect(color).not.toBe("rgb(174, 174, 178)");
    expect(size >= 24 || (size >= 18.66 && weight >= 600), `size ${size} weight ${weight}`).toBe(true);
  }
});
