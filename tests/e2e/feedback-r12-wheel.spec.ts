/**
 * Feedback round 12 (2026-12-25), voice mode's Steps page: it scrolls "like the way you scroll through the times when
 * you're setting an alarm". The current step sits in the middle on a yellow band that stays put; the others turn away.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS } from "./helpers";

const list = (page: Page) => page.getByRole("region", { name: "All steps" });
const at = async (page: Page) => Number(await list(page).locator('[aria-current="step"]').getAttribute("data-step"));

async function open(page: Page) {
  await page.goto(`/cook/preview?${DS}`);
  const pager = page.locator('[aria-roledescription="carousel"]');
  await expect(pager).toBeVisible();
  await page.waitForTimeout(400);
  await pager.evaluate((el) => el.scrollTo({ left: 2 * el.clientWidth, behavior: "instant" }));
  await page.waitForTimeout(400);
}
/** Where each step is drawn against the middle of the wheel, how far it is turned, and the band behind them. */
const look = (page: Page) =>
  list(page).evaluate((box) => {
    const r = box.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    const band = box.parentElement!.querySelector("[data-band]")!.getBoundingClientRect();
    return {
      band: { off: band.top + band.height / 2 - mid, height: band.height },
      steps: [...box.querySelectorAll("li > div")].map((e) => {
        const b = e.getBoundingClientRect();
        const m = new DOMMatrix(getComputedStyle(e).transform === "none" ? "" : getComputedStyle(e).transform);
        return { off: b.top + b.height / 2 - mid, height: b.height, turned: Math.abs(m.m23) > 0.01, hidden: getComputedStyle(e).visibility === "hidden" };
      }),
    };
  });
async function settled(page: Page, step: number) {
  await expect.poll(() => at(page)).toBe(step);
  await expect.poll(async () => Math.abs((await look(page)).steps[step].off)).toBeLessThanOrEqual(1.5);
}

test("R12-1 the current step is flat in the middle, on the band; its neighbours are turned away", async ({ page }) => {
  await open(page);
  await list(page).getByRole("listitem").nth(1).locator("div").click();
  await settled(page, 1);
  const { band, steps } = await look(page);
  expect(Math.abs(band.off)).toBeLessThanOrEqual(1);
  expect(Math.abs(band.height - steps[1].height)).toBeLessThanOrEqual(2);
  expect(steps[1].turned).toBe(false);
  for (const s of [steps[0], steps[2]]) expect(s.turned && !s.hidden).toBe(true);
});

test("R12-2 scrolling turns the wheel and it always settles on a step; the band never leaves the middle", async ({ page }) => {
  await open(page);
  const b = (await list(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(900);
  const first = await at(page);
  expect(first).toBeGreaterThan(0);
  await settled(page, first);
  expect(Math.abs((await look(page)).band.off)).toBeLessThanOrEqual(1);
  await page.mouse.wheel(0, 3000);
  await page.waitForTimeout(900);
  await settled(page, 4);
  await page.mouse.wheel(0, -3000);
  await page.waitForTimeout(900);
  await settled(page, 0);
});

test("R12-3 a finger's swipe settles on a step too, and stays there", async ({ browser }) => {
  const page = await (await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } })).newPage();
  await open(page);
  const b = (await list(page).boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = b.x + b.width / 2;
  const y = b.y + b.height * 0.7;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 15; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - i * 10 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => at(page)).toBeGreaterThan(0);
  await page.waitForTimeout(900);
  const n = await at(page);
  await settled(page, n);
  await page.waitForTimeout(500);
  expect(await at(page)).toBe(n);
  await page.context().close();
});

test("R12-4 with reduced motion nothing turns, and it still settles on a step", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await list(page).focus();
  await page.keyboard.press("ArrowDown");
  await settled(page, 1);
  expect((await look(page)).steps.some((s) => s.turned || s.hidden)).toBe(false);
});

test("R12-5 two quick taps go on two steps, even while the wheel is still turning", async ({ page }) => {
  await open(page);
  const b = (await list(page).boundingBox())!;
  for (let i = 0; i < 2; i++) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await settled(page, 2);
});
