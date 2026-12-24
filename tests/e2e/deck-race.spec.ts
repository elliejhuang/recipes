import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

/** Hold the first server action (the swap) for a moment, as a slow phone connection would. */
async function slowFirstAction(page: Page) {
  let held = false;
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (!held && req.method() === "POST" && req.headers()["next-action"]) {
      held = true;
      await new Promise((r) => setTimeout(r, 1500));
    }
    await route.continue();
  });
}

test("B7: Made it on a just-swapped card marks the swapped-in meal done, even on a slow connection", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await slowFirstAction(page);
  const first = page.locator("article").first();
  await first.getByRole("button", { name: "Swap" }).press("Enter");
  const option = page.getByRole("dialog").locator("ul button").first();
  const optionText = (await option.textContent())?.trim() ?? "";
  await option.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("article").first().getByRole("button", { name: "Made it" }).press("Enter");
  await page.getByRole("button", { name: "Save and close" }).click();
  const doneTitle = () => sandboxQuery("select coalesce(string_agg(title, '|'), '') from plan_meals where status = 'done'");
  await expect.poll(doneTitle, { timeout: 10000 }).not.toBe("");
  // The meal she marked is the one the card showed: the swapped-in option.
  expect(optionText.startsWith(doneTitle())).toBe(true);
});

test("B8 (guard for the B7 fix): Undo after swap-then-Made-it leaves one meal in the slot, not two", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await slowFirstAction(page);
  const first = page.locator("article").first();
  await first.getByRole("button", { name: "Swap" }).press("Enter");
  await page.getByRole("dialog").locator("ul button").first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("article").first().getByRole("button", { name: "Made it" }).press("Enter");
  await page.getByRole("button", { name: "Save and close" }).click();
  await page.getByRole("button", { name: "Undo" }).first().click();
  const slot = () =>
    sandboxQuery("select count(*) from plan_meals m join plan_meals o on o.date = m.date and o.period = m.period where o.plan_key = 'mon-breakfast' and m.status = 'queued'");
  await expect.poll(() => sandboxQuery("select count(*) from plan_meals where status = 'done'"), { timeout: 8000 }).toBe("0");
  await page.waitForTimeout(800);
  expect(slot()).toBe("1");
  await page.reload();
  await expect(page.locator('article[aria-label^="Breakfast:"]').first()).toBeVisible();
  const mondayBreakfasts = await page.locator(`xpath=//article[starts-with(@aria-label, "Breakfast:")][preceding-sibling::h2[1][contains(., "Monday, Dec 14")]]`).count();
  expect(mondayBreakfasts).toBe(1);
});
