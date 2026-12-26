// Feedback r14 (Ellie, Dec 26): "I kind of want the plates to be decorated instead of just the circle (in my recipes)".
import { expect, test } from "@playwright/test";
import { DS, sandboxQuery as sql } from "./helpers";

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

test("R14-3 the whole plate travels into the sheet, not just the food", async ({ page }) => {
  await page.route("**/plate.svg", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="tomato"/></svg>' }));
  sql("update recipes set image_url = 'http://localhost:9/plate.svg'");
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  await expect(picked.locator("img")).toBeVisible();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    new MutationObserver(() => {
      const rim = document.querySelector("[data-photo-flight] [data-plate]");
      if (rim) document.body.dataset.flew = rim.getAttribute("data-plate")!;
    }).observe(document.body, { childList: true });
  });
  const plate = await picked.locator("svg[data-plate]").getAttribute("data-plate");
  await picked.click();
  await expect(page.locator("body")).toHaveAttribute("data-flew", plate!);
});
