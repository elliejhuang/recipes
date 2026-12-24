/**
 * Round 6e: clear bugs the personas hit on 2026-12-23 (overnight/ideas/personas). Screen half.
 * The sandbox week starts Monday Dec 14 with nothing marked, and the clock says Wednesday Dec 16, noon.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, SANDBOX_TODAY, pinClock, reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());
test.afterAll(() => reseed());

const plan = async (page: Page) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
};
const orbDate = async (page: Page) => {
  const href = (await page.getByRole("link", { name: "Voice mode" }).getAttribute("href"))!;
  return sql(`select date from plan_meals where id = ${href.match(/\/cook\/(\d+)/)![1]}`);
};

test("the voice button opens one of today's meals, not Monday's", async ({ page }) => {
  await plan(page);
  expect(await orbDate(page)).toBe(SANDBOX_TODAY);
});
test("with nothing left today it opens the next meal coming up; with nothing ahead, the last one left", async ({ page }) => {
  sql(`update plan_meals set status = 'done' where date = '${SANDBOX_TODAY}' and status = 'queued'`);
  await plan(page);
  expect(await orbDate(page)).toBe("2026-12-17");
  sql(`update plan_meals set status = 'done' where date >= '${SANDBOX_TODAY}' and status = 'queued'`);
  await page.reload();
  await expect(page.locator("article").first()).toBeVisible();
  expect(await orbDate(page) < SANDBOX_TODAY).toBe(true);
});
// Retired: "Swap never offers to trade with a day that has gone by". Ellie asked to swap for any lunch this week; R5-4 checks that.
test("a grocery typed as 'basmati rice, 2 kg' keeps its 2 kg", async ({ page }) => {
  await pinClock(page);
  const id = sql("select grocery_list_id from plan_weeks order by id desc limit 1");
  await page.goto(`/groceries?list=${id}&${DS}`);
  const add = page.getByLabel("Add to list");
  await add.fill("basmati rice, 2 kg");
  await add.press("Enter");
  await expect.poll(() => sql("select name || '|' || quantity || '|' || unit from grocery_items where name ilike '%basmati%'")).toMatch(/^basmati rice\|2\|(kg|kilograms?)$/);
  await add.fill("limes, for the tacos");
  await add.press("Enter");
  await expect.poll(() => sql("select count(*) from grocery_items where name ilike 'limes%' and quantity is null")).toBe("1");
});
