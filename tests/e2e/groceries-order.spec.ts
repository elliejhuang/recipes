// U8: lists with something left to buy come before empty ones.
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("U8 groceries index puts lists with items to buy first", async ({ page }) => {
  await page.goto(`/groceries?${DS}`);
  const counts = await page.locator("ul li span", { hasText: "to buy" }).allInnerTexts();
  expect(counts.length).toBeGreaterThan(1);
  const n = counts.map((t) => parseInt(t, 10));
  const firstEmpty = n.indexOf(0);
  if (firstEmpty >= 0) expect(n.slice(firstEmpty).every((x) => x === 0), `order: ${counts.join(", ")}`).toBe(true);
});
