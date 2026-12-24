import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, watchErrors } from "./helpers";

// Sandbox week: Mon Dec 14 – Sun Dec 20 2026, nothing marked. Clock pinned to Wed Dec 16.
test.beforeEach(() => reseed());

/** Opens the card unless it's the next-up one, then uses the hidden Made it button that keyboards and VoiceOver get. */
async function madeIt(page: Page, day: string) {
  const card = firstCardOn(page, day);
  const toggle = card.locator("[data-meal-toggle]");
  const nextUp = page.locator("article").first().locator("[data-meal-toggle]");
  if ((await toggle.getAttribute("data-meal-toggle")) !== (await nextUp.getAttribute("data-meal-toggle"))) {
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  await card.getByRole("button", { name: "Made it" }).press("Enter");
  await page.getByRole("button", { name: "Save and close" }).click();
}

const strip = (page: Page) => page.getByRole("region", { name: "Today" });
const kcalOf = (page: Page, day: string) => firstCardOn(page, day).getByText(/\d[\d,]* kcal/).first();
const firstCardOn = (page: Page, day: string) =>
  page.locator(`xpath=//h2[contains(., "${day}")]/following-sibling::article[1]`);

// Round 1 removed the daily totals strip. These keep the intent (marking meals never corrupts what Today shows):
// the strip stays gone and each card's own macro numbers stay correct after Made it.
test("B4: Made it keeps the meal's macro numbers correct, and no daily totals strip returns", async ({ page }) => {
  const errors = watchErrors(page);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(strip(page)).toHaveCount(0);
  // Wednesday breakfast is 340 calories in the seed.
  await expect(kcalOf(page, "Wednesday, Dec 16")).toContainText("340 kcal");
  const mine = page.getByText(/^340 kcal/);
  const count = await mine.count();
  expect(count).toBeGreaterThan(0);
  await madeIt(page, "Wednesday, Dec 16");
  // The made card folds its macro line away; every other card keeps its numbers, before and after a reload.
  await expect(mine).toHaveCount(count - 1);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(mine).toHaveCount(count - 1);
  await expect(strip(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("B4: a meal done on another day doesn't change today's meal numbers", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const before = await kcalOf(page, "Wednesday, Dec 16").innerText();
  await madeIt(page, "Monday, Dec 14");
  await page.waitForTimeout(500);
  await page.reload();
  await expect(kcalOf(page, "Wednesday, Dec 16")).toHaveText(before);
  await expect(strip(page)).toHaveCount(0);
});

test("B4: today's day header says Today", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("h2", { hasText: "Wednesday, Dec 16" })).toContainText("Today");
  await expect(page.locator("h2", { hasText: "Thursday, Dec 17" })).toContainText("Tomorrow");
  await expect(page.locator("h2", { hasText: "Monday, Dec 14" })).not.toContainText("Today");
});
