/**
 * Feedback round 9 (2026-12-23), plan cards and the cooking view.
 *  Plan: no buttons on a card. Swipe left: Swap and Skip stay until one is tapped; a full swipe skips (round 10).
 *   The swipes work on an open card too. [data-card-action] are the same actions for keyboards and VoiceOver.
 *  Voice, Steps page: R9-5 (the steps stay put) is gone; round 12 made it a wheel, see feedback-r12-wheel.spec.ts.
 *   Ingredients page: always lands square, with its side margin.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}
async function drag(page: Page, el: Locator, dx: number) {
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  const [x0, y] = [box.x + box.width - 20, box.y + 50];
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 + (dx * i) / 12, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(450);
}
const act = (card: Locator, k: string) => card.locator(`[data-swipe-action="${k}"]`);

test("R9-1 a long swipe that isn't a full one still waits, with Skip and Swap both showing", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  const count = await page.locator("article").count();
  await drag(page, card, -262); // used to skip at about 240
  for (const k of ["skip", "swap"]) await expect(act(card, k)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("article")).toHaveCount(count);
});

test("R9-2 a full swipe skips (round 10; it used to open Swap), and Undo brings the meal back", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  const [count, label] = [await page.locator("article").count(), await card.getAttribute("aria-label")];
  await drag(page, card, -320);
  await expect(page.locator("article")).toHaveCount(count - 1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("[data-toast-undo]").click();
  await expect(page.locator("article")).toHaveCount(count);
  await expect(card).toHaveAttribute("aria-label", label!);
});

test("R9-3 no buttons to see on a card, closed or open; the keyboard still has all three", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  for (const open of [false, true]) {
    if (open) await card.locator("[data-meal-toggle]").click();
    for (const k of ["done", "swap", "skip"]) expect((await card.locator(`[data-card-action="${k}"]`).boundingBox())!.width).toBeLessThanOrEqual(1);
  }
  await card.locator('[data-card-action="done"]').focus();
  await page.keyboard.press("Tab");
  const swap = card.locator('[data-card-action="swap"]');
  await expect(swap).toBeFocused();
  expect((await swap.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("R9-4 an open card swipes too, and a tap on it puts it back without closing it", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  await card.locator("[data-meal-toggle]").click();
  await page.waitForTimeout(400);
  await drag(page, card, -190);
  await expect(act(card, "skip")).toBeVisible();
  await card.locator("[data-meal-title]").click({ force: true, position: { x: 230, y: 10 } });
  await expect(act(card, "skip")).toBeHidden();
  await expect(card.locator("[data-meal-toggle]")).toHaveAttribute("aria-expanded", "true");
});

const list = (page: Page) => page.getByRole("region", { name: "All steps" });
async function cook(page: Page, tab: number) {
  await page.goto(`/cook/preview?${DS}`);
  const pager = page.locator('[aria-roledescription="carousel"]');
  await expect(pager).toBeVisible();
  await page.waitForTimeout(400);
  await pager.evaluate((el, i) => el.scrollTo({ left: i * el.clientWidth, behavior: "instant" }), tab);
  await page.waitForTimeout(300);
  return pager;
}
test("R9-6 on a short screen the current step is always in full view", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await cook(page, 2);
  const box = (await list(page).boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 60);
  for (let i = 0; i < 10; i++) {
    const r = (await list(page).locator('[aria-current="step"]').boundingBox())!;
    expect(r.y).toBeGreaterThanOrEqual(box.y - 1);
    expect(r.y + r.height).toBeLessThanOrEqual(box.y + box.height + 1);
    await page.mouse.wheel(0, 50);
    await page.waitForTimeout(250);
  }
});

test("R9-7 the ingredients land square with their margin, can't be dragged sideways, and a pager left off its mark is put right", async ({ page }) => {
  const pager = await cook(page, 1);
  const x = () => pager.getByRole("listitem").first().evaluate((e) => e.getBoundingClientRect().left);
  expect(await x()).toBe(24);
  const region = pager.getByRole("region", { name: "Ingredients" });
  expect(await region.evaluate((e) => getComputedStyle(e).overflowX)).toBe("hidden");
  // What the phone did: at rest, 24px too far.
  await pager.evaluate((e) => { e.style.scrollSnapType = "none"; e.scrollTo({ left: e.clientWidth + 24, behavior: "instant" }); });
  await expect.poll(x).toBe(24);
});
