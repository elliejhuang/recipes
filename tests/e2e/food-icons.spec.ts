// Ellie, Dec 26: "little Fig style hand-drawn icons to represent, like, breakfast, lunch, snack, dinner, dessert".
import { expect, test } from "@playwright/test";
import { DS, pinClock } from "./helpers";

test("each meal card on Plan shows its own meal's icon, beside the word", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const cards = page.locator("article[data-meal-card]");
  await expect(cards.first()).toBeVisible();
  const seen = new Set<string>();
  for (const card of await cards.all()) {
    const meal = (await card.getAttribute("aria-label"))!.split(":")[0].toLowerCase();
    await expect(card.locator("[data-food-icon]")).toHaveCount(1);
    await expect(card.locator("[data-food-icon]")).toHaveAttribute("data-food-icon", meal);
    seen.add(meal);
  }
  expect(seen.size).toBeGreaterThan(2);
});

test("the Recipes menu has an icon for each meal, all lined up", async ({ page }) => {
  await page.goto(`/?view=recipes&${DS}`);
  await page.locator('h1 button[aria-haspopup="menu"]').click();
  const icons = page.getByRole("menuitemradio").locator("[data-food-icon]");
  await expect(icons).toHaveCount(4);
  expect(await icons.evaluateAll((all) => all.map((i) => i.getAttribute("data-food-icon")))).toEqual(["breakfast", "lunch", "dinner", "snack"]);
  expect(new Set(await icons.evaluateAll((all) => all.map((i) => Math.round(i.getBoundingClientRect().x)))).size).toBe(1);
});

test("the tab bar's icons are drawn in the same style, with a line that shows on purple and on white", async ({ page }) => {
  await page.goto(`/?${DS}`);
  const bar = page.getByRole("navigation", { name: "Primary" });
  await expect(bar.locator("[data-food-icon]")).toHaveCount(3);
  const line = (name: string) => bar.locator(`[data-food-icon="${name}"]`).evaluate((e) => getComputedStyle(e.querySelector('path[stroke^="var"]')!).stroke);
  expect(await line("plan")).toBe("rgb(93, 59, 102)");
  expect(await line("groceries")).toBe("rgb(253, 246, 238)");
});
