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

// Ellie, Dec 26: "you should be able to switch the outline that the plate gets", where the photo's size is adjusted.
test("R14-4 a plate picked from the photo sheet is kept, and the photo's place isn't touched", async ({ page }) => {
  sql("update recipes set image_url = '/vercel.svg', photo_focus_x = 70, photo_focus_y = 30, photo_zoom = 1.8, plate = null");
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  const dealt = await picked.locator("svg[data-plate]").getAttribute("data-plate");
  await picked.click();
  await page.getByRole("button", { name: "Change photo" }).click();
  const sheet = page.getByRole("dialog", { name: "Photo" });
  const plates = sheet.getByRole("radiogroup", { name: "Plate" }).getByRole("radio");
  await expect(plates).toHaveCount(9);
  await expect(plates.and(page.locator('[aria-checked="true"]')).locator("svg")).toHaveAttribute("data-plate", dealt!);

  const other = plates.and(page.locator('[aria-checked="false"]')).last();
  const name = await other.locator("svg[data-plate]").getAttribute("data-plate");
  await other.click();
  await sheet.getByRole("button", { name: "Save photo" }).click();
  await expect(sheet).toHaveCount(0);
  expect(sql("select plate, photo_focus_x, photo_focus_y, photo_zoom from recipes where plate is not null")).toBe(`${name}|70|30|1.8`);
  await expect(page.locator(`[data-recipe-photo] svg[data-plate="${name}"]`)).toBeVisible();
});
