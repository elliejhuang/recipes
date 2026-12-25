/**
 * Feedback round 12 (2026-12-25), meals: "The whole like skipped meals and like swapping is not super clear to me ... I want
 * to be able to see the meals that I didn't skip in like a clearer way, or the meals I did skip, and try them. And the meals
 * that I made, I also want to see, like, I just want to see all of them."
 *
 * CONTRACT
 *  Plan: tablist "This week's meals" with tabs "To make", "Skipped" and "Made", each followed by its count.
 *  Skipped: one listitem per meal skipped or swapped out. "Make today" always; "Undo skip" while its day is ahead; "Undo swap"
 *   while the meal that replaced it is still to come. Each goes to "To make" with the meal on screen, and the toast takes it back.
 *  Made: regions "This week" and "Earlier weeks".
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery, weekTab } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const state = (title: string) => sql(`select string_agg(status || ' ' || date, ',' order by id) from plan_meals where title = '${title}'`);
const row = (page: Page, title: string) => page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: title });
const card = (page: Page, title: string) => page.locator("article", { hasText: title });
async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
}
const nameLunches = () => sql("update plan_meals set title = 'Lunch of ' || split_part(plan_key, '-', 1) where period = 'lunch' and status = 'queued'");
/** Swaps a card through its sheet, with the button keyboards use. */
async function swap(page: Page, from: string, to: RegExp) {
  await expect(async () => {
    await card(page, from).getByRole("button", { name: /^Swap/ }).press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("dialog").getByRole("button", { name: to }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("R12-m1 the switch counts each kind, and arrow keys move it", async ({ page }) => {
  sql("update plan_meals set status = 'skipped' where plan_key = 'tue-lunch'");
  sql("update plan_meals set status = 'done' where plan_key in ('mon-lunch', 'mon-dinner')");
  const left = sql("select count(*) from plan_meals where status = 'queued'");
  await plan(page);
  await expect(page.getByRole("tab", { name: `To make ${left}` })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Skipped 1" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Made 2" })).toBeVisible();
  await weekTab(page, "Skipped");
  await expect(page.locator("article:visible")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Made 2" })).toBeFocused();
  await expect(page.getByRole("tabpanel").getByRole("listitem")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("R12-m2 'Undo skip' goes back to its own day while that's ahead; a past one offers only today", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set status = 'skipped' where title in ('Lunch of mon', 'Lunch of fri')");
  await plan(page);
  await weekTab(page, "Skipped");
  await expect(row(page, "Lunch of mon").getByRole("button", { name: "Undo skip" })).toHaveCount(0);
  await expect(row(page, "Lunch of mon").getByRole("button", { name: "Make today" })).toBeVisible();
  await row(page, "Lunch of fri").getByRole("button", { name: "Undo skip" }).click();
  await expect(card(page, "Lunch of fri")).toBeInViewport();
  await expect(page.getByText("Back on Friday")).toBeVisible();
  await expect.poll(() => state("Lunch of fri")).toBe("queued 2026-12-18");
});

test("R12-m3 a swapped-out meal says what replaced it, and 'Undo swap' puts it back; so does the toast, the other way", async ({ page }) => {
  nameLunches();
  // Friday's lunch is swapped for the lunch skipped on Tuesday.
  sql("update plan_meals set status = 'skipped' where title = 'Lunch of tue'");
  await plan(page);
  await swap(page, "Lunch of fri", /Lunch of tue/);
  await expect.poll(() => state("Lunch of fri")).toBe("swapped 2026-12-18");
  await weekTab(page, "Skipped");
  await expect(row(page, "Lunch of fri")).toContainText("Swapped for Lunch of tue");
  await row(page, "Lunch of fri").getByRole("button", { name: "Undo swap" }).click();
  await expect(card(page, "Lunch of fri")).toBeInViewport();
  await expect(card(page, "Lunch of tue")).toHaveCount(0);
  await expect.poll(() => state("Lunch of fri")).toBe("queued 2026-12-18");
  await expect.poll(() => state("Lunch of tue"), "its copy is gone, the skipped one stays").toBe("skipped 2026-12-15");
  await page.locator("[data-toast-undo]").click();
  await expect(card(page, "Lunch of tue")).toBeVisible();
  await expect(card(page, "Lunch of fri")).toHaveCount(0);
  await expect.poll(() => state("Lunch of fri")).toBe("swapped 2026-12-18");
});

test("R12-m4 swapped with one of Claude's alternates, undone, then swapped again: one card in the slot every time", async ({ page }) => {
  const [id, date] = sql("select m.id || '|' || m.date from plan_meals m where m.status = 'queued' and m.date >= '2026-12-16' and exists (select 1 from plan_meals a where a.alternate_of = m.id) order by m.date, m.position limit 1").split("|");
  sql(`update plan_meals set title = 'First choice' where id = ${id}`);
  sql(`update plan_meals set title = 'Other choice' where id = (select min(id) from plan_meals where alternate_of = ${id})`);
  await plan(page);
  const total = await page.locator("article").count();
  for (let i = 0; i < 2; i++) {
    await swap(page, "First choice", /Other choice/);
    await expect.poll(() => state("Other choice")).toBe(`queued ${date}`);
    await expect(card(page, "Other choice")).toBeVisible();
    await expect(card(page, "First choice")).toHaveCount(0);
    await weekTab(page, "Skipped");
    await row(page, "First choice").getByRole("button", { name: "Undo swap" }).click();
    await expect.poll(() => state("First choice")).toBe(`queued ${date}`);
    await expect(card(page, "First choice")).toBeVisible();
    await expect(card(page, "Other choice")).toHaveCount(0);
    await expect(page.locator("article")).toHaveCount(total);
  }
});

test("R12-m5 'Make today' on a swapped-out meal keeps both; once the replacement is made there's no swap to undo", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set status = 'skipped' where title = 'Lunch of tue'");
  await plan(page);
  await swap(page, "Lunch of fri", /Lunch of tue/);
  await expect.poll(() => state("Lunch of fri")).toBe("swapped 2026-12-18");
  await weekTab(page, "Skipped");
  await row(page, "Lunch of fri").getByRole("button", { name: "Make today" }).click();
  await expect.poll(() => state("Lunch of fri")).toBe("queued 2026-12-16");
  await expect(card(page, "Lunch of tue")).toBeVisible();
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => state("Lunch of fri"), "swapped out again, not skipped").toBe("swapped 2026-12-18");
  sql("update plan_meals set status = 'done' where title = 'Lunch of tue' and status = 'queued'");
  await page.reload();
  await weekTab(page, "Skipped");
  await expect(row(page, "Lunch of fri").getByRole("button", { name: "Make today" })).toBeVisible();
  await expect(row(page, "Lunch of fri").getByRole("button", { name: "Undo swap" })).toHaveCount(0);
});

test("R12-m6 Made shows this week and every week before it, and an old one can be rated", async ({ page }) => {
  sql("update plan_meals set status = 'done', title = 'Made now' where plan_key = 'mon-lunch'");
  sql(`with w as (insert into plan_weeks (week_of, targets, raw) select '2026-11-30', targets, raw from plan_weeks limit 1 returning id)
    insert into plan_meals (week_id, recipe_id, plan_key, date, period, position, title, status)
    select w.id, (select min(recipe_id) from plan_meals), 'old-' || n, date '2026-11-30' + n % 7, 'dinner', n, 'Old dinner ' || n, 'done' from w, generate_series(1, 12) n`);
  // The newest week is the current one, so trade the two weeks' meals.
  const [cur, old] = [sql("select week_id from plan_meals where title = 'Made now'"), sql("select week_id from plan_meals where title = 'Old dinner 1'")];
  sql(`update plan_meals set week_id = case week_id when ${cur} then ${old} else ${cur} end`);
  await plan(page);
  const made = await weekTab(page, "Made");
  await expect(made.getByRole("region", { name: "This week" }).getByRole("listitem")).toHaveCount(1);
  const earlier = made.getByRole("region", { name: "Earlier weeks" });
  await expect(earlier.getByRole("listitem")).toHaveCount(10);
  await earlier.getByRole("button", { name: "Show all 12" }).click();
  await expect(earlier.getByRole("listitem")).toHaveCount(12);
  await earlier.getByRole("button", { name: "Rate: Old dinner 12" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("radio").nth(2).click();
  await d.getByRole("button", { name: "Done" }).click();
  await expect.poll(() => sql("select rating from plan_meals where title = 'Old dinner 12'")).toBe("3");
  await expect(row(page, "Old dinner 12").getByRole("img", { name: "3 out of 5 stars" })).toBeVisible();
});

test("R12-m7 a skip still counts when 'Skipped' is tapped while the card is sliding away", async ({ page }) => {
  nameLunches();
  await plan(page);
  await expect(async () => {
    await card(page, "Lunch of wed").getByRole("button", { name: /^Skip/ }).press("Enter");
    await page.getByRole("tab", { name: /^Skipped/ }).click();
    await expect(row(page, "Lunch of wed")).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect.poll(() => state("Lunch of wed")).toBe("skipped 2026-12-16");
});
