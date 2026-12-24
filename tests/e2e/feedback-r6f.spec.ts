/**
 * Round 6f (overnight 2026-12-23): worst-case content, gestures and lost ratings. Found by overnight checks and the persona
 * study (overnight/ideas/personas); the fixes are Claude's idea.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());
test.afterAll(() => reseed());

const plan = async (page: Page) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
};
const wheel = async (page: Page) => {
  sql("update recipes set meal_periods = '{main}' where id in (select id from recipes order by id limit 9)");
  sql("update recipes set tags = '{}' where id in (select id from recipes order by id limit 9)");
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("option").nth(3)).toBeAttached();
  await page.waitForTimeout(500);
};
/** Where the whole wheel is: the x of one photo that always exists. */
const at = (page: Page) => page.locator("#wheel-add").evaluate((e) => new DOMMatrixReadOnly(getComputedStyle(e).transform).m41 + new DOMMatrixReadOnly(getComputedStyle(e).transform).m42);

test("a recipe name with one very long word stays on the page", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  sql("update recipes set title = 'Slow-roasted chicken and Rindfleischetikettierungsüberwachungsaufgaben ' || id");
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("button", { name: "Spin" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("stars are kept as soon as they're tapped, even if the app closes before Done", async ({ page }) => {
  await plan(page);
  await page.locator("article").first().getByRole("button", { name: "Made it" }).press("Enter");
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("radio").nth(3).click();
  await expect.poll(() => sql("select count(*) from plan_meals where rating = 4 and status = 'done'")).toBe("1");
  await sheet.getByRole("radio").nth(1).click();
  await expect.poll(() => sql("select count(*) from plan_meals where rating = 2 and status = 'done'")).toBe("1");
});

test("a finger stops the spinning wheel, and lifting it doesn't open a recipe", async ({ page }) => {
  await wheel(page);
  await page.evaluate(() => { Math.random = () => 0.999; crypto.getRandomValues = ((a: Uint32Array) => { a.fill(4294967294); return a; }) as typeof crypto.getRandomValues; });
  const box = (await page.getByRole("listbox").boundingBox())!;
  await page.getByRole("button", { name: "Spin" }).click();
  await page.mouse.move(box.x + box.width / 2, box.y + 110);
  await page.waitForTimeout(150);
  await page.mouse.down();
  await page.waitForTimeout(60);
  const held = await at(page);
  await page.waitForTimeout(300);
  expect(Math.abs((await at(page)) - held)).toBeLessThan(1);
  await page.mouse.up();
  await page.waitForTimeout(700);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("dragging the wheel, holding still, then letting go doesn't throw it", async ({ page }) => {
  await wheel(page);
  const box = (await page.getByRole("listbox").boundingBox())!;
  const picked = () => page.locator('[role="option"][aria-selected="true"]').getAttribute("id");
  const [x, y] = [box.x + box.width / 2, box.y + 110];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(x - i * 10, y); await page.waitForTimeout(12); }
  await page.waitForTimeout(500);
  const held = await picked();
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect(await picked()).toBe(held);
});

const openSwap = async (page: Page) => {
  await plan(page);
  await page.locator("article").first().getByRole("button", { name: "Swap", exact: true }).press("Enter");
  const sheet = page.getByRole("dialog");
  await page.waitForTimeout(600);
  const b = (await sheet.boundingBox())!;
  return { sheet, x: b.x + b.width / 2, y: b.y + 14, top: b.y };
};
test("the Swap sheet keeps going down when it's pulled down, never back up", async ({ page }) => {
  const { x, y } = await openSwap(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x, y + i * 12); await page.waitForTimeout(12); }
  await page.evaluate(() => {
    const w = window as unknown as { __tops: number[] };
    w.__tops = [];
    const read = () => { const d = document.querySelector('[role="dialog"]'); if (d) { w.__tops.push(d.getBoundingClientRect().top); requestAnimationFrame(read); } };
    read();
  });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const tops = await page.evaluate(() => (window as unknown as { __tops: number[] }).__tops);
  expect(tops.length).toBeGreaterThan(3);
  for (let i = 1; i < tops.length; i++) expect(tops[i], `frame ${i}`).toBeGreaterThanOrEqual(tops[i - 1] - 1);
  expect(tops[tops.length - 1]).toBeGreaterThan(tops[0] + 100);
});
test("a quick flick closes the Swap sheet, even after resting a finger on it", async ({ page }) => {
  const { x, y } = await openSwap(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  for (let i = 1; i <= 5; i++) await page.mouse.move(x, y + i * 17);
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
