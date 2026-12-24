/**
 * Feedback round 11 (2026-12-24): "Make calories page look a bit simpler than it is now, kind of overwhelming with so
 * many things that look the same."
 *  The per-serving total leads. Each ingredient is one line with one number; a tap opens its macros, one at a time.
 */
import { expect, test } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());

test("R11-1 the calories sheet opens as a total and a plain list; one ingredient opens at a time", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await page.waitForTimeout(800);
  await page.locator('[role="option"][aria-selected="true"]').click();
  await page.getByRole("button", { name: /^Edit calories/ }).click();
  const c = page.getByRole("dialog", { name: "Calories" });
  await expect(c).toBeVisible();
  await expect(c.getByRole("textbox"), "only the total is a box").toHaveCount(1);
  await expect(c.getByRole("button", { name: "Scan label" })).toHaveCount(0);
  const size = (l: ReturnType<typeof c.locator>) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const lines = c.locator("li button[aria-expanded]");
  expect(await size(c.getByRole("textbox"))).toBeGreaterThanOrEqual(2 * (await size(lines.first().locator("span").first())));
  await lines.nth(0).click();
  await expect(c.getByRole("textbox")).toHaveCount(5);
  await lines.nth(1).click();
  await expect(lines.nth(0)).toHaveAttribute("aria-expanded", "false");
  await expect(c.getByRole("textbox")).toHaveCount(5);
  await expect(c.getByRole("button", { name: "Scan label" })).toHaveCount(1);
  for (const b of await lines.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
