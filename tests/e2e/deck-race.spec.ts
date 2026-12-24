import { expect, test, type Locator, type Page } from "@playwright/test";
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

/**
 * The card has no visible buttons any more. B7 uses the swipes a finger makes: halfway left leaves Swap and Skip
 * showing (a full left swipe skips), and a full right swipe is Made it. B8 uses the hidden buttons that keyboards and
 * VoiceOver get, so both ways of acting on a just-swapped card stay covered.
 */
async function swipe(page: Page, card: Locator, dx: number) {
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  const x0 = dx < 0 ? box.x + box.width - 20 : box.x + 20;
  await page.mouse.move(x0, box.y + 50);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x0 + (dx * i) / 10, box.y + 50);
  await page.mouse.up();
}

/**
 * An option that replaces the meal, not one that trades days with another card (those say which day and are listed
 * first). Only a replacement gives the card a new row on the server, which is the race B7 and B8 are about.
 */
const replacement = (page: Page) =>
  page.getByRole("dialog").locator("ul button").filter({ has: page.locator("span", { hasText: /^[\d,]+ kcal/ }) }).first();

test("B7: Made it on a just-swapped card marks the swapped-in meal done, even on a slow connection", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await slowFirstAction(page);
  const first = page.locator("article").first();
  await swipe(page, first, -190); // halfway: Swap and Skip stay showing
  await page.waitForTimeout(450); // the card settles
  await first.locator('[data-swipe-action="swap"]').click();
  const option = replacement(page);
  const optionText = (await option.textContent())?.trim() ?? "";
  await option.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await swipe(page, page.locator("article").first(), 320); // Made it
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
  await replacement(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("article").first().getByRole("button", { name: "Made it" }).press("Enter");
  await page.getByRole("button", { name: "Save and close" }).click();
  // Wait for the swap and the mark to save. Otherwise the checks below pass before either has happened. (The app's
  // Undo waits for that save too.)
  await expect.poll(() => sandboxQuery("select count(*) from plan_meals where status = 'done'"), { timeout: 10000 }).toBe("1");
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
