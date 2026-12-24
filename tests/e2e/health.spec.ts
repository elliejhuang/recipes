/** Apple Health in About me, with a stand-in for the iPhone app's bridge. */
import { expect, test, type Page } from "@playwright/test";

const about = (page: Page) => page.getByRole("button", { name: "About me", exact: true });
const health = (page: Page) => page.getByRole("switch", { name: "Apple Health" });
const weight = (page: Page) => page.getByRole("spinbutton", { name: "Weight" });

async function open(page: Page, result?: object) {
  if (result) {
    await page.addInitScript((r) => {
      Object.assign(window, { __myTableNative: { readHealth: async () => r } });
    }, result);
  }
  await page.goto("/plan/import");
  await about(page).click();
  await expect(weight(page)).toBeVisible();
}

test("outside the iPhone app there is no Apple Health row", async ({ page }) => {
  await open(page);
  await expect(health(page)).toHaveCount(0);
});

test("turning it on fills in weight and activity; an edit survives the next visit", async ({ page }) => {
  await open(page, { data: { days: 28, weightLb: 138.2, weightAt: 1000, exerciseMinutes: 1000, steps: 200000, workouts: [] } });
  await expect(health(page)).not.toBeChecked();
  await expect(weight(page)).toHaveValue("");
  await health(page).click();
  await expect(health(page)).toBeChecked();
  await expect(weight(page)).toHaveValue("138.2");
  await expect(page.locator("[data-about]").getByText("Active", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/health-on.png" });
  await weight(page).fill("140");
  await page.waitForTimeout(500);
  await page.reload();
  await about(page).click();
  await expect(health(page)).toBeChecked();
  await expect(page.getByText("Weight and activity are up to date.")).toBeVisible();
  await expect(weight(page)).toHaveValue("140");
  await health(page).click();
  await expect(health(page)).not.toBeChecked();
  await expect(weight(page)).toHaveValue("140");
});

test("nothing allowed: it says where to look and changes nothing", async ({ page }) => {
  await open(page, { data: { days: 28, exerciseMinutes: 0, steps: 0, workouts: [] } });
  await health(page).click();
  await expect(page.getByText(/Nothing found/)).toBeVisible();
  await expect(weight(page)).toHaveValue("");
});
