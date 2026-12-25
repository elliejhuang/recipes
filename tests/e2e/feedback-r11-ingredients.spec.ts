/**
 * Feedback round 11 (2026-12-24), voice mode's Ingredients page: no label on screen, the list centered, and the type as
 * large as it can be with each ingredient on one line.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());

async function open(page: Page) {
  await pinClock(page);
  await page.goto(`/cook/preview?${DS}`);
  await page.getByRole("button", { name: "Show Ingredients page" }).click();
  const region = page.getByRole("region", { name: "Ingredients" });
  await expect(region.getByRole("listitem").first()).toBeInViewport();
  return region;
}
/** Each line's type size, and whether it takes more than one row. */
const lines = (page: Page) =>
  page.getByRole("region", { name: "Ingredients" }).locator("[data-line]").evaluateAll((els) =>
    els.map((e) => {
      const size = parseFloat(getComputedStyle(e).fontSize);
      return { size, wraps: (e as HTMLElement).offsetHeight > size * 1.9 };
    }));

test("R11-1 no label on screen, and every line is centered", async ({ page }) => {
  const region = await open(page);
  const heading = (await region.getByRole("heading", { name: "Ingredients" }).boundingBox())!;
  expect(heading.width).toBeLessThanOrEqual(1);
  const off = await region.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return [...e.querySelectorAll("[data-line]")].map((l) => { const b = l.getBoundingClientRect(); return Math.abs(b.left + b.width / 2 - (r.left + r.width / 2)); });
  });
  expect(off.length).toBeGreaterThan(0);
  expect(Math.max(...off)).toBeLessThanOrEqual(1);
});

test("R11-2 the type is one size, as large as fits on one line, and follows the screen's width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const at390 = await lines(page);
  expect(new Set(at390.map((l) => l.size)).size).toBe(1);
  expect(at390[0].size).toBeGreaterThanOrEqual(22);
  expect(at390.some((l) => l.wraps)).toBe(false);
  await page.setViewportSize({ width: 280, height: 700 });
  await expect.poll(async () => (await lines(page))[0].size).toBeLessThan(at390[0].size);
  const narrow = await lines(page);
  expect(narrow.some((l) => l.wraps)).toBe(false);
  // One size up, something would no longer fit, unless it's already at the largest.
  if (narrow[0].size < 26) {
    const over = await page.getByRole("region", { name: "Ingredients" }).locator("ul").evaluate((ul, size) => {
      ul.style.whiteSpace = "nowrap";
      ul.style.overflowWrap = "normal";
      ul.style.fontSize = `${size + 1}px`;
      const wide = [...ul.querySelectorAll<HTMLElement>("[data-line]")].some((l) => l.offsetWidth > ul.clientWidth);
      ul.style.whiteSpace = "";
      ul.style.overflowWrap = "";
      ul.style.fontSize = `${size}px`;
      return wide;
    }, narrow[0].size);
    expect(over).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await lines(page))[0].size).toBe(at390[0].size);
});
