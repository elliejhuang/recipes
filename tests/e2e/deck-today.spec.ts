import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, watchErrors } from "./helpers";

// Sandbox week: Mon Dec 14 – Sun Dec 20 2026, nothing marked. Clock pinned to Wed Dec 16.
test.beforeEach(() => reseed());

/** Only the next-up card shows its buttons; open any other card first. */
async function madeIt(page: Page, day: string) {
  const card = firstCardOn(page, day);
  const btn = card.getByRole("button", { name: "Made it" });
  if (!(await btn.isVisible())) await card.locator("[data-meal-toggle]").click();
  await btn.click();
  await page.getByRole("button", { name: "Save and close" }).click();
}

const strip = (page: Page) => page.getByRole("region", { name: "Today" });
const calories = (page: Page) => strip(page).locator("dd").first();
const firstCardOn = (page: Page, day: string) =>
  page.locator(`xpath=//h2[contains(., "${day}")]/following-sibling::article[1]`);

test("B4: Today counts what was eaten today, not on the first unfinished day", async ({ page }) => {
  const errors = watchErrors(page);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(calories(page)).toHaveText(/^0\s*\/\s*1,900$/);

  // Wednesday breakfast is 340 calories in the seed.
  await madeIt(page, "Wednesday, Dec 16");
  await expect(calories(page)).toHaveText(/^340\s*\/\s*1,900$/);

  // And it still says so after a reload (the server's total, not just the optimistic one).
  await page.waitForTimeout(500);
  await page.reload();
  await expect(calories(page)).toHaveText(/^340\s*\/\s*1,900$/);
  expect(errors).toEqual([]);
});

test("B4: a meal done on another day doesn't count toward today", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await madeIt(page, "Monday, Dec 14");
  await page.waitForTimeout(500);
  await page.reload();
  await expect(calories(page)).toHaveText(/^0\s*\/\s*1,900$/);
});

test("B4: today's day header says Today", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("h2", { hasText: "Wednesday, Dec 16" })).toContainText("Today");
  await expect(page.locator("h2", { hasText: "Thursday, Dec 17" })).toContainText("Tomorrow");
  await expect(page.locator("h2", { hasText: "Monday, Dec 14" })).not.toContainText("Today");
});
