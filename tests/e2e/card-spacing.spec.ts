// U9: an open meal card leaves a 16px breath between the last ingredient and its buttons.
import { expect, test } from "@playwright/test";
import { DS, pinClock } from "./helpers";

test("U9 open card: ingredients sit at least 16px above the actions", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const card = page.locator("article").filter({ has: page.getByRole("button", { name: "Made it" }) }).first();
  await card.locator("[data-meal-toggle]").click();
  const last = card.locator("ul li").last();
  await expect(last).toBeVisible();
  await page.waitForTimeout(600); // let the collapse settle
  const li = await last.boundingBox();
  const btn = await card.getByRole("button", { name: "Made it" }).boundingBox();
  expect(btn!.y - (li!.y + li!.height)).toBeGreaterThanOrEqual(16);
});
