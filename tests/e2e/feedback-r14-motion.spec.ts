/**
 * Ellie, 2026-12-26: "Work on making the animations more intentional like the card color expanding to fill the background".
 * Each movement shows where something came from or went; afterwards nothing is left over and everything still works.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery as sql, watchErrors, weekTab } from "./helpers";

test.beforeEach(() => reseed());
test.afterAll(() => reseed());

/** Remembers every animation started from script: what moved, and between which keyframes. */
async function record(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    w.__moves = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames: any, options: any) {
      const el = this as HTMLElement;
      w.__moves.push({ in: el.closest("[data-card-reveal]")?.getAttribute("data-card-reveal") ?? (el.closest("[data-photo-flight]") ? "photo" : el.id || el.tagName), color: el.style.backgroundColor, transform: frames.transform, clipPath: frames.clipPath, ms: options.duration });
      return animate.call(this, frames, options);
    };
  });
}
const moves = (page: Page, where: string) => page.evaluate((k) => (window as any).__moves.filter((m: any) => m.in === k), where) as Promise<{ color: string; transform?: string[]; clipPath?: string[]; ms: number }[]>;
const cover = (page: Page) => page.locator("[data-card-reveal]");

/** Opens the fourth card, part way down the page, and gives back what's needed to compare it later. */
async function openCard(page: Page) {
  const id = await page.locator("article").nth(3).getAttribute("data-meal-card");
  const card = page.locator(`[data-meal-card="${id}"]`);
  await card.locator("[data-meal-toggle]").click();
  await page.waitForTimeout(450);
  await card.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - 120));
  await page.waitForTimeout(100);
  return { id, card, top: (await card.boundingBox())!.y };
}

test("the card's colour grows into the cooking screen, and closing brings the same card back, open and in place", async ({ page }) => {
  const errors = watchErrors(page);
  await record(page);
  await page.goto(`/?${DS}`);
  const { id, card, top } = await openCard(page);
  const color = await card.locator(":scope > .overflow-hidden").evaluate((e) => getComputedStyle(e).backgroundColor);
  await card.getByRole("link", { name: "Start cooking" }).click();
  await page.waitForURL(new RegExp(`/cook/${id}`));
  await expect(cover(page)).toHaveCount(0);
  await expect(page.locator("[data-cook-screen]")).toHaveCSS("background-color", color);
  const grew = (await moves(page, "open")).find((m) => m.color === color)!;
  expect(grew.transform![0], "starts as the card").toBe("none");
  expect(grew.ms).toBeLessThanOrEqual(400);

  await page.getByRole("link", { name: "Close voice mode" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(cover(page)).toHaveCount(0);
  const shrank = (await moves(page, "close")).find((m) => m.color === color && m.transform)!;
  expect(shrank.transform!.at(-1), "ends as the card").toBe("none");
  await expect(card.locator("[data-meal-toggle]")).toHaveAttribute("aria-expanded", "true");
  expect(Math.abs((await card.boundingBox())!.y - top)).toBeLessThanOrEqual(2);
  // Nothing is left in the way.
  await card.locator("[data-meal-toggle]").click();
  await expect(card.locator("[data-meal-toggle]")).toHaveAttribute("aria-expanded", "false");
  expect(errors).toEqual([]);
});

test("the travelling name lands where the heading is", async ({ page }) => {
  sql("update plan_meals set title = 'Roasted salmon with a very long name that needs three lines on its card' where status = 'queued'");
  await page.goto(`/?${DS}`);
  const { card } = await openCard(page);
  await page.route("**/cook/**", async (r) => { await new Promise((f) => setTimeout(f, 1200)); await r.continue(); });
  await card.getByRole("link", { name: "Start cooking" }).click();
  await page.waitForTimeout(600);
  const word = await cover(page).locator(".text-ink > span").first().boundingBox();
  await expect(cover(page)).toHaveCount(0);
  const heading = await page.locator("[data-cook-screen] h1").evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getClientRects()[0]; return { x: b.x, y: b.y }; });
  expect(Math.abs(word!.x - heading.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(word!.y + word!.height / 2 - (heading.y + 12))).toBeLessThanOrEqual(4);
});

test("a cooking screen that never comes doesn't leave the colour up", async ({ page }) => {
  await page.goto(`/?${DS}`);
  const { card } = await openCard(page);
  await page.route("**/cook/**", () => {});
  await card.getByRole("link", { name: "Start cooking" }).click();
  await expect(cover(page)).toHaveCount(1);
  await expect(cover(page)).toHaveCount(0, { timeout: 6000 });
});

test("a recipe's photo travels from the wheel into its sheet and back", async ({ page }) => {
  await record(page);
  await page.route("**/plate.svg", (r) => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="tomato"/></svg>' }));
  sql("update recipes set image_url = 'http://localhost:9/plate.svg'");
  await page.goto(`/?view=recipes&${DS}`);
  const pick = page.locator('[role="option"][aria-selected="true"]');
  await expect(pick.locator("img")).toBeVisible();
  await page.waitForTimeout(300);
  await pick.getByRole("link").click();
  const photo = page.getByRole("dialog").locator("[data-recipe-photo]");
  await expect(page.locator("[data-photo-flight]")).toHaveCount(1);
  await expect(page.locator("[data-photo-flight]")).toHaveCount(0);
  await expect(photo).toBeVisible();
  const box = (await photo.boundingBox())!;
  const [there] = await moves(page, "photo");
  const [x, y] = there.transform![1].match(/-?[\d.]+/g)!.map(Number);
  expect(Math.abs(x - box.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(y - box.y)).toBeLessThanOrEqual(1);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("[data-photo-flight]")).toHaveCount(0);
  expect(await moves(page, "photo")).toHaveLength(2);
  await expect(pick).toBeVisible();
});

test("the white pill slides to the tab that's picked, on every switch", async ({ page }) => {
  await record(page);
  await page.goto(`/?${DS}`);
  const slides = async () => (await moves(page, "SPAN")).filter((m) => m.clipPath).length;
  await weekTab(page, "History");
  expect(await slides()).toBe(1);
  await weekTab(page, "Make");
  expect(await slides()).toBe(2);
  await page.locator("article").first().getByRole("tab", { name: "Steps" }).click();
  await expect.poll(slides).toBe(3);
  await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Groceries" }).click();
  await expect.poll(slides).toBe(4);
});

test.describe("with reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("nothing moves, only fades, and the card still comes back open", async ({ page }) => {
    await record(page);
    await pinClock(page);
    await page.goto(`/?${DS}`);
    await weekTab(page, "History");
    await weekTab(page, "Make");
    const { id, card, top } = await openCard(page);
    await card.getByRole("link", { name: "Start cooking" }).click();
    await page.waitForURL(new RegExp(`/cook/${id}`));
    await expect(cover(page)).toHaveCount(0);
    await page.getByRole("link", { name: "Close voice mode" }).click();
    await expect(card.locator("[data-meal-toggle]")).toHaveAttribute("aria-expanded", "true");
    await expect(cover(page)).toHaveCount(0);
    expect(Math.abs((await card.boundingBox())!.y - top)).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => (window as any).__moves.filter((m: any) => m.transform || m.clipPath))).toEqual([]);
  });
});
