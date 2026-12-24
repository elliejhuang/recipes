/**
 * Feedback round 5b (2026-12-22): three bugs the independent grader reproduced after round 5 was built.
 *  R5b-1 "it should allow me to swap for any lunch in this week's meal plan": lunches that share a title were hidden.
 *  R5b-2 a skipped meal swapped into a slot, then swapped out again, must come back to the Skipped list without a reload.
 *  R5b-3 two lunches on the same day can't trade: nothing would change.
 *  R5b-4 undoing a trade that never saved must not send the trade.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}
async function openSwap(page: Page, card: Locator) {
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  const [x0, y] = [box.x + box.width - 30, box.y + 50];
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 - (190 * i) / 12, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(450);
  await card.locator('[data-swipe-action="swap"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
}
const nameLunches = () => sql("update plan_meals set title = 'Lunch of ' || split_part(plan_key, '-', 1) where period = 'lunch' and status = 'queued'");
const lunch = (page: Page, d: string) => page.locator(`article[aria-label="Lunch: Lunch of ${d}"]`);
const skippedList = (page: Page) => page.getByRole("region", { name: "Earlier this week" });

test("R5b-1 lunches that share a title are offered once, with the soonest day", async ({ page }) => {
  // Round 6: "Well, you shouldn't repeat ... none of those should repeat." (Round 5 listed one row per day.)
  nameLunches();
  sql("update plan_meals set title = 'Lentil bowl' where title in ('Lunch of thu', 'Lunch of fri', 'Lunch of sat')");
  await plan(page);
  await openSwap(page, lunch(page, "wed"));
  const same = page.getByRole("dialog").getByRole("button", { name: /Lentil bowl/ });
  await expect(same).toHaveCount(1);
  await expect(same, "it says which day").toContainText("Tomorrow");
});

test("R5b-2 a skipped lunch swapped in and then swapped out again is back under Skipped, with no reload", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set status = 'skipped', acted_at = now() where title = 'Lunch of tue'");
  await plan(page);
  await openSwap(page, lunch(page, "fri"));
  await page.getByRole("dialog").getByRole("button", { name: /Lunch of tue/ }).click();
  await expect(lunch(page, "tue")).toBeVisible();
  await expect(skippedList(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await openSwap(page, lunch(page, "tue"));
  // Friday's own lunch, which was swapped out a moment ago.
  await page.getByRole("dialog").getByRole("button", { name: /Lunch of fri.*Swapped out/ }).click();
  await expect(lunch(page, "tue")).toHaveCount(0);
  await expect(skippedList(page).getByRole("listitem").filter({ hasText: "Lunch of tue" }).getByRole("img", { name: "Skipped", exact: true })).toBeVisible();
});

test("R5b-3 a second lunch on the same day isn't offered as a trade", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set date = (select date from plan_meals where title = 'Lunch of wed') where title = 'Lunch of thu'");
  await plan(page);
  await openSwap(page, lunch(page, "wed"));
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: /Lunch of fri/ })).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: /Lunch of thu/ })).toHaveCount(0);
});

test("R5b-4 undoing a trade that failed to save leaves the plan alone", async ({ page }) => {
  nameLunches();
  const dates = () => sql("select string_agg(title || date, ',' order by title) from plan_meals where title like 'Lunch of%' and status = 'queued'");
  const before = dates();
  await plan(page);
  await openSwap(page, lunch(page, "wed"));
  let posts = 0;
  await page.route("**/*", async (r) => {
    if (r.request().method() !== "POST") return r.continue();
    if (++posts > 1) return r.continue();
    await new Promise((f) => setTimeout(f, 2500)); // slow, then lost
    await r.abort();
  });
  await page.getByRole("dialog").getByRole("button", { name: /Lunch of fri/ }).click();
  await page.locator("[data-toast-undo]").click();
  await page.waitForTimeout(4500);
  expect(posts).toBeGreaterThanOrEqual(1);
  expect(dates()).toBe(before);
  const y = async (d: string) => (await lunch(page, d).boundingBox())!.y;
  expect(await y("wed")).toBeLessThan(await y("fri"));
});
