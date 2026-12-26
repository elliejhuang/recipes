// Feedback r14 (Ellie, Dec 26): "I kind of want the plates to be decorated instead of just the circle (in my recipes)".
import { expect, test } from "@playwright/test";
import { DS } from "./helpers";

test("R14-1 every recipe on the wheel is a decorated plate, and opens on the same one", async ({ page }) => {
  await page.goto(`/?view=recipes&${DS}`);
  const recipes = page.locator('[role="option"]:not(#wheel-add)');
  await expect(recipes.first()).toBeVisible();
  await expect(page.locator('[role="option"] svg[data-plate]')).toHaveCount(await recipes.count());

  const picked = page.locator('[role="option"][aria-selected="true"]');
  const plate = await picked.locator("svg[data-plate]").getAttribute("data-plate");
  await picked.click();
  await expect(page.locator("[data-recipe-photo] svg[data-plate]")).toHaveAttribute("data-plate", plate!);
});

test("R14-2 the painted rim shows all round the food", async ({ page }) => {
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  const rim = (await picked.locator("svg[data-plate]").boundingBox())!;
  const food = (await picked.locator("svg[data-plate] + div").boundingBox())!;
  for (const gap of [food.x - rim.x, food.y - rim.y, rim.x + rim.width - food.x - food.width, rim.y + rim.height - food.y - food.height]) {
    expect(gap).toBeGreaterThan(20);
  }
});
