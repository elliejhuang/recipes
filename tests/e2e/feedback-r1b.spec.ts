/**
 * Feedback round 1b (2026-12-21): Ellie's picks from the mockups.
 * - Tab bar: a Dusty Grape island with a white active pill, the orb nested at its right end.
 * - "Reduce the amount of dusty grape": Made it in a pale color, Swap and Skip text or icon only.
 * - Recipe wheel: the "Orbit" (photos on a big arc, the pick largest), with a + to add a recipe.
 * - Recipe sheet: close and Edit sit on one row (seen in the round 1 review).
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());

const GRAPE = "rgb(75, 78, 109)";
const WHITE = "rgb(255, 255, 255)";

const lum = (rgb: string) => {
  const [r, g, b] = rgb.match(/\d+/g)!.slice(0, 3).map((v) => Number(v) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}

test("R1b-1 tab bar: a Dusty Grape island, inset and rounded, with a white active pill", async ({ page }) => {
  await plan(page);
  const nav = page.getByRole("navigation", { name: "Primary" });
  const n = await nav.evaluate((el) => {
    // The island is the nav itself or its first painted child.
    const painted = [el, ...el.querySelectorAll<HTMLElement>("*")].find((x) => getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)")!;
    const r = painted.getBoundingClientRect();
    const s = getComputedStyle(painted);
    return { bg: s.backgroundColor, radius: parseFloat(s.borderTopLeftRadius), left: r.left, right: innerWidth - r.right, width: r.width, top: r.top, bottom: r.bottom };
  });
  expect(n.bg).toBe(GRAPE);
  expect(n.radius).toBeGreaterThanOrEqual(24);
  expect(n.left).toBeGreaterThanOrEqual(8);
  expect(n.right).toBeGreaterThanOrEqual(8);
  // A fuller island, not a small pill: spans most of the width.
  expect(n.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 2 * 28);
  const active = nav.locator('[aria-current="page"]');
  await expect(active).toHaveCount(1);
  expect(await active.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(WHITE);
});

test("R1b-2 tab bar: the voice orb sits inside the island at its right end", async ({ page }) => {
  await plan(page);
  // The painted island, not the nav's full-width wrapper.
  const nav = await page.getByRole("navigation", { name: "Primary" }).evaluate((el) => {
    const painted = [el, ...el.querySelectorAll<HTMLElement>("*")].find((x) => getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)")!;
    const r = painted.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
  const orb = (await page.getByLabel("Voice mode").boundingBox())!;
  const cy = orb.y + orb.height / 2;
  expect(cy).toBeGreaterThanOrEqual(nav.y);
  expect(cy).toBeLessThanOrEqual(nav.y + nav.height);
  expect(Math.abs(nav.x + nav.width - (orb.x + orb.width))).toBeLessThanOrEqual(16);
});

test("R1b-3 less grape: Made it is pale, Swap and Skip have only a soft fill", async ({ page }) => {
  // Round 6: "The swap and skip buttons don't look very visible" (they were unfilled). Still no solid grape.
  await plan(page);
  const card = page.locator("article").first();
  const made = await card.getByRole("button", { name: "Made it" }).evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(made).not.toBe(GRAPE);
  expect(lum(made)).toBeGreaterThan(0.6);
  for (const name of ["Swap", "Skip"]) {
    const alpha = await card.getByRole("button", { name }).evaluate((el) => {
      const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      cx.fillStyle = getComputedStyle(el).backgroundColor;
      cx.fillRect(0, 0, 1, 1);
      return cx.getImageData(0, 0, 1, 1).data[3] / 255;
    });
    expect(alpha, `${name} has a fill`).toBeGreaterThan(0.05);
    expect(alpha, `${name} fill stays soft`).toBeLessThanOrEqual(0.25);
  }
});

async function recipes(page: Page) {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("option").first()).toBeVisible();
}

const boxes = (page: Page) =>
  page.getByRole("option").evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { selected: e.getAttribute("aria-selected") === "true", x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, visible: r.width > 0 && r.right > 0 && r.left < innerWidth };
    }),
  );

test("R1b-4 orbit: the pick is the largest photo, neighbours sit lower and smaller to each side", async ({ page }) => {
  await recipes(page);
  const all = (await boxes(page)).filter((b) => b.visible);
  expect(all.length).toBeGreaterThanOrEqual(3);
  const pick = all.find((b) => b.selected)!;
  expect(pick).toBeTruthy();
  const others = all.filter((b) => !b.selected);
  for (const o of others) expect(o.w).toBeLessThan(pick.w);
  // The pick is roughly centred and big.
  expect(Math.abs(pick.x - page.viewportSize()!.width / 2)).toBeLessThanOrEqual(24);
  expect(pick.w).toBeGreaterThanOrEqual(160);
  // An arc: the nearest neighbour on each side is lower than the pick.
  const left = others.filter((o) => o.x < pick.x).sort((a, b) => b.x - a.x)[0];
  const right = others.filter((o) => o.x > pick.x).sort((a, b) => a.x - b.x)[0];
  expect(left && right).toBeTruthy();
  expect(left.y).toBeGreaterThan(pick.y + 4);
  expect(right.y).toBeGreaterThan(pick.y + 4);
});

test("R1b-5 orbit: dragging sideways turns it to another recipe", async ({ page }) => {
  await recipes(page);
  const before = await page.locator('[role="option"][aria-selected="true"]').getAttribute("aria-label");
  const wheel = (await page.getByRole("listbox").boundingBox())!;
  const y = wheel.y + wheel.height / 2;
  await page.mouse.move(wheel.x + wheel.width * 0.75, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(wheel.x + wheel.width * 0.75 - (wheel.width * 0.4 * i) / 12, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = await page.locator('[role="option"][aria-selected="true"]').getAttribute("aria-label");
  expect(after).not.toBe(before);
});

test("R1b-6 orbit: a + on the orbit adds a recipe, and there's no separate Add recipe button", async ({ page }) => {
  await recipes(page);
  const plus = page.getByRole("listbox").locator('a[href^="/recipes/new"]');
  await expect(plus).toHaveCount(1);
  await expect(plus).toHaveAccessibleName(/add (a )?recipe/i);
  const outside = await page.locator('a[href^="/recipes/new"]').count();
  expect(outside).toBe(1);
});

test("R1b-7 recipe sheet: close sits top right, and there is no Edit button (round 8: always editable)", async ({ page }) => {
  await recipes(page);
  await page.locator('[role="option"][aria-selected="true"]').click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(600);
  await expect(sheet.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("textbox", { name: "Recipe name" })).toBeVisible();
  const close = (await sheet.getByRole("button", { name: /close/i }).first().boundingBox())!;
  const s = (await sheet.boundingBox())!;
  expect(s.x + s.width - (close.x + close.width)).toBeLessThanOrEqual(16);
  expect(close.y - s.y).toBeLessThanOrEqual(16);
});
