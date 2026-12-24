import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

const firstCard = (page: Page) => page.locator("article").first();

test("B5: a note written without a star rating is saved", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await firstCard(page).getByRole("button", { name: "Made it" }).press("Enter");
  await page.getByLabel("Note").fill("Too salty, halve the soy");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => sandboxQuery("select coalesce(string_agg(note, '|'), '') from plan_meals where note is not null")).toBe("Too salty, halve the soy");
});

test("B6 (guard, not reproduced): tapping two swap options in a row leaves the screen and the server agreeing", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  // Lunch has an alternate and a rotation pick, so two options.
  const lunch = page.locator('article[aria-label^="Lunch:"]').first();
  await lunch.locator("[data-meal-toggle]").click();
  await lunch.getByRole("button", { name: "Swap" }).press("Enter");
  const options = page.getByRole("dialog").locator("ul button");
  await expect(options.nth(1)).toBeVisible();
  // Two taps inside the sheet's closing animation.
  await options.evaluateAll((els) => {
    (els[0] as HTMLElement).click();
    (els[1] as HTMLElement).click();
  });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(1200);
  const lunchTitle = () => page.locator('article[aria-label^="Lunch:"]').first().getAttribute("aria-label");
  const shown = await lunchTitle();
  await page.reload();
  expect(await lunchTitle()).toBe(shown);
});
