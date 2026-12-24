/** Round 7c (2026-12-23): the grader's findings, in the app. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const list = () => sql("select string_agg(name || '|' || coalesce(detail,'-') || '|' || checked, ';' order by position, id) from grocery_items");
const inSlot = (key: string) => sql(`select string_agg(title, ';') from plan_meals where status = 'queued' and period = 'lunch' and date = (select date from plan_meals where plan_key = '${key}')`);

async function plan(page: Page) {
  sql("update plan_meals set title = 'Friday farro salad' where plan_key = 'fri-lunch'");
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}
const card = (page: Page, title: string) => page.locator("article", { hasText: title });
async function swap(page: Page, from: string, to: RegExp) {
  const c = card(page, from).first();
  await c.scrollIntoViewIfNeeded();
  const b = (await c.boundingBox())!;
  const x = b.x + b.width - 40, y = b.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x - 19 * i, y);
  await page.waitForTimeout(120);
  await page.mouse.up();
  await c.getByRole("button", { name: /^Swap/ }).click();
  await page.waitForTimeout(350);
  await page.getByRole("dialog").getByRole("button", { name: to }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("R7-c10 swapping a meal out and later back puts it in its slot and leaves the list alone, for a leftover too", async ({ page }) => {
  const before = list();
  await plan(page);
  await swap(page, "Friday farro salad", /Tuna white bean tartine/);
  await expect.poll(() => inSlot("fri-lunch")).toBe("Tuna white bean tartine");
  await page.reload();
  await swap(page, "Tuna white bean tartine", /Friday farro salad/);
  await expect.poll(() => inSlot("fri-lunch")).toBe("Friday farro salad");
  expect(list()).toBe(before);
  await page.reload();
  await swap(page, "Leftover chicken and broccoli", /Tuna white bean tartine/);
  await expect.poll(() => inSlot("wed-lunch")).toBe("Tuna white bean tartine");
  await page.reload();
  await swap(page, "Tuna white bean tartine", /Leftover chicken and broccoli/);
  await expect.poll(() => inSlot("wed-lunch")).toBe("Leftover chicken and broccoli");
  expect(list()).toBe(before);
});

test("R7-c11 a made meal swapped in buys nothing", async ({ page }) => {
  sql("update plan_meals set status = 'done', title = 'Monday made salad' where plan_key = 'mon-lunch'");
  const before = list();
  await plan(page);
  await swap(page, "Friday farro salad", /Monday made salad/);
  await expect.poll(() => inSlot("fri-lunch")).toBe("Monday made salad");
  expect(list()).toBe(before);
});

test("R7-c12 swap, tick, Undo: what she ticked stays as it was", async ({ page }) => {
  await plan(page);
  await swap(page, "Friday farro salad", /Tuna white bean tartine/);
  await expect.poll(() => inSlot("fri-lunch")).toBe("Tuna white bean tartine");
  sql("update grocery_items set checked = true where name like 'farro%'");
  const ticked = list();
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => inSlot("fri-lunch")).toBe("Friday farro salad");
  expect(list()).toBe(ticked);
});

test("R7-c13 two quick swaps, then Undo: one meal in the slot, the one before the last swap", async ({ page }) => {
  await plan(page);
  await page.route("**/*", async (r) => { if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 1500)); await r.continue().catch(() => {}); });
  await swap(page, "Friday farro salad", /Lentil soup/);
  await swap(page, "Lentil soup", /Tuna white bean tartine/);
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => inSlot("fri-lunch"), { timeout: 15_000 }).toBe("Lentil soup with a soft egg");
  // Two swaps and the Undo each take 1.5 s here, one after another, so let all three land first.
  await page.waitForTimeout(6000);
  expect(inSlot("fri-lunch")).toBe("Lentil soup with a soft egg");
});

async function week(page: Page) {
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("button", { name: "Copy for Claude" })).toBeEnabled();
}
async function copied(page: Page) {
  await page.evaluate(() => void ((window as any).__copied = ""));
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied as string)).not.toBe("");
  const t = await page.evaluate(() => (window as any).__copied as string);
  return t.slice(0, t.indexOf("Plan my next week"));
}
const made = (page: Page): Locator => page.locator("article", { hasText: "Badly rated bowl" });

test("R7-c14 a rated meal she leaves out stays out of the copy: after a reload and the week after; she can put it back", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 1, title = 'Badly rated bowl' where plan_key = 'mon-lunch'");
  await pinClock(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void ((window as any).__copied = String(t)) } }));
  await week(page);
  expect(await copied(page)).toContain("Badly rated bowl");
  await made(page).focus();
  await page.keyboard.press("Delete");
  await made(page).getByRole("button", { name: "Remove" }).click();
  await expect(made(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.reload();
  await week(page);
  await expect(made(page)).toHaveCount(0);
  expect(await copied(page)).not.toContain("Badly rated bowl");
  await page.getByRole("button", { name: "About me", exact: true }).click();
  await page.getByRole("button", { name: /^Recipes I.ve made/ }).click();
  // Round 9: the panel is her whole history now, so it keeps what she only left out of the copy.
  await expect(page.locator("[data-history]")).toContainText("Badly rated bowl");
  await page.getByRole("button", { name: "Put back" }).click();
  await expect(made(page)).toHaveCount(1);
  await made(page).focus();
  await page.keyboard.press("Delete");
  await made(page).getByRole("button", { name: "Remove" }).click();
  await page.waitForTimeout(500);
  sql("insert into plan_weeks (week_of, targets, raw) values ('2026-12-21', '{}', '')");
  await week(page);
  expect(await copied(page)).not.toContain("Badly rated bowl");
});
