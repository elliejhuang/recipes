/**
 * Feedback round 10 (2026-12-24), on the before and after page.
 *  Calories sheet: "scan label on the right ... all of the 4 different macros on the bottom. Make them easier to edit."
 *  Shapes: rounded rectangles, not pills, for anything you tap that says a word. Round buttons hold only an icon.
 *  Plan cards: all the way left skips; halfway, then a tap, swaps. The Ingredients | Steps switch is on closed cards too.
 *  Last week: one short hint, above the meals. Hints never take two lines. Undo never touches the bottom bar.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const rect = async (l: Locator) => (await l.boundingBox())!;

async function drag(page: Page, el: Locator, dx: number, release = true, dy = 50) {
  await el.scrollIntoViewIfNeeded();
  const b = await rect(el);
  const [x, y] = [b.x + b.width - 20, b.y + dy];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x + (dx * i) / 12, y);
    await page.waitForTimeout(16);
  }
  if (release) await page.mouse.up();
  await page.waitForTimeout(450);
}
async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}
async function calories(page: Page) {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await page.waitForTimeout(800);
  await page.locator('[role="option"][aria-selected="true"]').click();
  await page.getByRole("button", { name: /^Edit calories/ }).click();
  const c = page.getByRole("dialog", { name: "Calories" });
  await expect(c).toBeVisible();
  return c;
}

/** Round 11: an ingredient's macros and Scan label show once its line is tapped. */
async function openRow(c: Locator, n = 0) {
  const row = c.getByRole("listitem").nth(n);
  await row.locator("button[aria-expanded]").click();
  await expect(row.getByRole("button", { name: "Scan label" })).toBeVisible();
  await c.page().waitForTimeout(400);
  return row;
}

test("R10-1 an open ingredient has Scan label on its right and calories, protein, fat and fiber in one row under it", async ({ page }) => {
  const c = await calories(page);
  const row = await openRow(c);
  const [name, scan, all] = [await rect(row.locator("button[aria-expanded] span").first()), await rect(row.getByRole("button", { name: "Scan label" })), await rect(row)];
  expect(scan.x).toBeGreaterThanOrEqual(name.x + name.width);
  expect(scan.x + scan.width).toBeCloseTo(all.x + all.width, 0);
  const boxes = await Promise.all(["kcal", "g protein", "g fat", "g fiber"].map((l) => rect(row.locator("label").filter({ has: page.getByLabel(l, { exact: true }) }))));
  for (const [i, b] of boxes.entries()) {
    expect(b.y).toBeCloseTo(boxes[0].y, 0);
    expect(b.y).toBeGreaterThanOrEqual(scan.y + scan.height);
    expect(b.height, "easy to hit").toBeGreaterThanOrEqual(48);
    if (i) expect(b.x).toBeGreaterThan(boxes[i - 1].x + boxes[i - 1].width);
  }
});

test("R10-2 a tap selects the number, going from one box to the next keeps both, and what's not touched stays", async ({ page }) => {
  const c = await calories(page);
  const row = await openRow(c);
  const at = (l: string) => row.getByLabel(l, { exact: true });
  const fiber = await at("g fiber").inputValue();
  await at("kcal").click();
  await page.keyboard.type("321");
  await at("g protein").click();
  await page.waitForTimeout(1200); // the calories are saved while the cursor is in protein
  await expect(at("g protein"), "a save doesn't take the box you're in").toBeFocused();
  await page.keyboard.type("44");
  await at("g fat").click();
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  const saved = () => sql("select calories_override || '/' || protein_override || '/' || fat_override from ingredients where calories_override = 321");
  await expect.poll(saved).toBe("321/44/12");
  await expect(at("kcal")).toHaveValue("321");
  await expect(at("g protein")).toHaveValue("44");
  await expect(at("g fiber")).toHaveValue(fiber);
  // Emptied, it goes back to the estimate.
  await at("kcal").fill("");
  await page.keyboard.press("Enter");
  await expect.poll(saved).toBe("");
  await expect(at("kcal")).not.toHaveValue("");
});

test("R10-3 halfway left shows Swap beside the card and Skip outside it; all the way skips, with no sheet", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  const count = await page.locator("article").count();
  const act = (k: string) => card.locator(`[data-swipe-action="${k}"]`);
  await drag(page, card, -190);
  expect((await rect(act("swap"))).x).toBeLessThan((await rect(act("skip"))).x);
  await act("swap").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("article")).toHaveCount(count);
  await drag(page, card, -320, false);
  await expect(act("skip")).toBeVisible();
  await expect(act("swap"), "Skip fills the space before you let go").toHaveCSS("opacity", "0");
  await page.mouse.up();
  await expect(page.locator("article")).toHaveCount(count - 1);
});

test("R10-4 the switch is on a closed card, and Steps opens the card to the steps", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  const toggle = card.locator("[data-meal-toggle]");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await card.getByRole("tab", { name: "Steps" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(card.getByRole("tab", { name: "Steps" })).toHaveAttribute("aria-selected", "true");
  await toggle.click();
  await expect(card.getByRole("tab", { name: "Ingredients" })).toHaveAttribute("aria-selected", "true");
  await toggle.click();
  await expect(card.getByRole("tab", { name: "Ingredients" }), "opens to what it showed").toHaveAttribute("aria-selected", "true");
});

test("R10-5 Last week's hint is one line, above the meals", async ({ page }) => {
  sql("update plan_meals set status='done', acted_at=now() where plan_key in ('mon-dinner','mon-lunch')");
  sql("update plan_meals set status='skipped', acted_at=now() where plan_key = 'tue-lunch'");
  await pinClock(page);
  await page.goto(`/plan/import?${DS}`);
  const hint = page.getByText("Tap to edit, swipe left to leave out");
  await expect(hint).toContainText("1 skipped");
  const b = await rect(hint);
  expect(b.height).toBeLessThanOrEqual(21);
  expect(await hint.evaluate((e) => e.scrollWidth <= e.clientWidth), "nothing cut off").toBe(true);
  expect(b.y + b.height).toBeLessThanOrEqual((await rect(page.getByRole("button", { name: /^Edit / }).first())).y);
});

test("R10-6 Undo stays clear of the bottom bar on Plan and Groceries", async ({ page }) => {
  const bar = page.getByRole("navigation", { name: "Primary" }).locator("> div > div");
  await plan(page);
  await drag(page, page.locator("article").first(), -320);
  const clear = async (undo: Locator) => {
    await expect(undo).toBeVisible();
    const u = await rect(undo.locator(".."));
    expect(u.y + u.height + 8).toBeLessThanOrEqual((await rect(bar)).y);
  };
  await clear(page.locator("[data-toast-undo]"));
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  await drag(page, page.locator("li").filter({ has: page.getByRole("checkbox") }).first(), -160, true, 22);
  await clear(page.locator("[data-undo]"));
});

test("R10-7 no pills: every button that says a word is a rounded rectangle", async ({ page }) => {
  await pinClock(page);
  const pills = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("button, a[href]")]
        .filter((e) => e.checkVisibility() && !e.closest('nav, [role="listbox"]') && e.innerText.trim())
        .filter((e) => {
          const [s, b] = [getComputedStyle(e), e.getBoundingClientRect()];
          return s.backgroundColor !== "rgba(0, 0, 0, 0)" && b.width > b.height * 1.2 && parseFloat(s.borderTopLeftRadius) >= b.height / 2;
        })
        .map((e) => e.innerText),
    );
  for (const path of ["/", "/?view=recipes", "/groceries?list=week", "/plan/import", "/recipes/import", "/recipes/new", "/cook/preview"]) {
    await page.goto(path + (path.includes("?") ? "&" : "?") + DS);
    await page.waitForTimeout(700);
    expect(await pills(), path).toEqual([]);
  }
});
