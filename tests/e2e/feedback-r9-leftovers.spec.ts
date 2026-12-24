/**
 * Small leftovers found on 2026-12-24 with all of round 9 put together.
 *  A step that appears twice in a row can be cleared without leaving a blank one behind.
 *  Voice reads the groceries still in use after a week that came without any.
 *  Groceries: swiping an item drops its text cursor (the focus outline showed as a dark line beside Delete), and the
 *   message with Undo sits above the tab bar, as it does on Plan.
 */
import { expect, test } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());
test.afterAll(() => reseed());

test("R9-l1 clearing the first of two identical steps leaves the other, not a blank", async ({ page }) => {
  sql("update recipes set method = E'Stir.\\nStir.\\nServe.', meal_periods = '{main}' where title like 'Lemon herb%'");
  sql("update recipes set meal_periods = '{}' where title not like 'Lemon herb%'");
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await page.waitForTimeout(500);
  await page.locator('[role="option"][aria-selected="true"]').click();
  const d = page.getByRole("dialog").first();
  await d.getByRole("tab", { name: "Steps" }).click();
  const step = d.getByRole("textbox", { name: "Step", exact: true });
  await expect(step).toHaveCount(3);
  await step.first().fill("");
  await step.first().blur();
  await expect(step).toHaveCount(2);
  await expect(step.nth(0)).toHaveValue("Stir.");
  await expect(step.nth(1)).toHaveValue("Serve.");
});

test("R9-l2 a week that came without groceries: voice reads the list the Groceries tab still shows", async ({ page }) => {
  sql("insert into plan_weeks (week_of, targets, raw) values ('2026-12-21', '{}', '')");
  sql("insert into plan_meals (week_id, recipe_id, plan_key, date, period, position, title, servings) select w.id, m.recipe_id, 'x', '2026-12-21', 'dinner', 0, 'Next dinner', 1 from plan_weeks w, plan_meals m where w.week_of = '2026-12-21' and m.plan_key = 'mon-dinner'");
  const id = sql("select id from plan_meals where plan_key = 'x'");
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = class { onresult: unknown = null; start() { w.__rec = this; } stop() {} abort() {} };
    w.webkitSpeechRecognition = w.SpeechRecognition;
  });
  await page.goto(`/cook/${id}?${DS}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__rec)).toBe(true);
  await page.evaluate(() => (window as any).__rec.onresult({ results: [Object.assign([{ transcript: "what's left on the grocery list" }], { isFinal: true })] }));
  await expect(page.getByRole("group", { name: "Talk" })).toContainText(/chicken breast/);
});

test("R9-l3 groceries: no outline beside Delete, and Undo clear of the tab bar", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/groceries?list=week&${DS}`);
  const item = page.getByRole("textbox", { name: "Item" }).first();
  await expect(item).toBeVisible();
  await page.waitForTimeout(400);
  const b = (await item.boundingBox())!;
  await page.mouse.move(b.x + 200, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + 60, b.y + 20, { steps: 8 });
  await expect(item).not.toBeFocused();
  await page.mouse.up();
  const undo = page.locator("[data-undo]");
  await expect(undo).toBeVisible();
  const [u, nav] = [(await undo.boundingBox())!, (await page.getByRole("navigation", { name: "Primary" }).locator("> div > div").boundingBox())!];
  expect(u.y + u.height).toBeLessThanOrEqual(nav.y);
});

test("R9-l4 with no plan, the voice page's button has the same name as everywhere else", async ({ page }) => {
  sql("update plan_meals set status = 'done' where status = 'queued'");
  await page.goto(`/cook/next?${DS}`);
  await expect(page.getByRole("link", { name: "Plan next week" })).toBeVisible();
  await expect(page.getByText("Import week")).toHaveCount(0);
});

test("R9-l5 a meal that's gone says so and leads back to Plan", async ({ page }) => {
  await page.goto(`/cook/999999?${DS}`);
  await page.getByRole("link", { name: "Back to Plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
});

test("R9-l6 a very long name stops at four lines on a closed card and shows whole on an open one", async ({ page }) => {
  sql("update plan_meals set title = repeat('Slow roasted salmon with ginger ', 8)");
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const card = page.locator("article").first();
  const h = async () => (await card.locator("[data-meal-title]").boundingBox())!.height;
  await expect(card).toBeVisible();
  expect(await h()).toBeLessThanOrEqual(4 * 32 + 1);
  await card.locator("[data-meal-toggle]").click();
  await expect.poll(h).toBeGreaterThan(5 * 32);
});

test("R9-l7 the note's hint is dark enough to read, and an amount takes a tap anywhere in its row", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  const faint = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-faint").trim());
  expect(faint).toBe("#6e6e73"); // 4.7 to 1 on the grey fields
  await page.waitForTimeout(500);
  await page.locator('[role="option"][aria-selected="true"]').click();
  const amount = page.getByRole("dialog").first().getByRole("textbox", { name: "Amount" }).first();
  await expect(amount).toBeVisible();
  await page.waitForTimeout(600);
  const b = (await amount.boundingBox())!;
  await page.mouse.click(b.x + 20, b.y + b.height + 5);
  await expect(amount).toBeFocused();
});
