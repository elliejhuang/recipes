/**
 * Feedback round 9 (2026-12-23), recipes and groceries. Contract:
 *  Recipes: the page doesn't scroll when it fits. Sheet: "Change photo", "Meals: …. Change", "Edit calories: …" and
 *   "Delete recipe" are buttons that open a dialog over it; an empty amount says "Amount"; a focused line offers "Add a swap".
 *  Groceries: [data-ground="sky"] makes the whole page blue. The Delete reveal is a pill.
 *  A message with Undo leaves after about 4 seconds. Every meal photo is round.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const RED = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22400%22 height=%22300%22%3E%3Crect width=%22400%22 height=%22300%22 fill=%22red%22/%3E%3C/svg%3E";
const id = () => sql("select id from recipes where title like 'Lemon herb%' or title like 'Miso salmon, greens%' order by id desc limit 1");
const SKY = "rgb(211, 231, 244)";

async function sheet(page: Page) {
  sql(`update recipes set meal_periods = '{}' where id <> ${id()}`);
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  await picked.click();
  const d = page.getByRole("dialog").first();
  await expect(d.getByRole("textbox", { name: "Ingredient" }).first()).toBeVisible();
  await page.waitForTimeout(600);
  return d;
}
const raws = () => sql(`select string_agg(raw || case when selected then '' else ' (off)' end, ';' order by position, id) from ingredients where recipe_id = ${id()}`);

test("R9-r1 Recipes doesn't scroll when it fits, and still can in a very short window", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("button", { name: "Spin" })).toBeVisible();
  const look = () => page.evaluate(() => ({ over: document.documentElement.scrollHeight - innerHeight, y: getComputedStyle(document.documentElement).overflowY }));
  expect((await look()).over).toBeLessThanOrEqual(0);
  expect((await look()).y).toBe("hidden");
  const [spin, nav] = [(await page.getByRole("button", { name: "Spin" }).boundingBox())!, (await page.getByRole("navigation").boundingBox())!];
  expect(spin.y + spin.height).toBeLessThanOrEqual(nav.y);
  await page.setViewportSize({ width: 390, height: 500 });
  expect((await look()).y).not.toBe("hidden");
});

test("R9-r2 a long title stops at two lines beside the photo, and shows whole while it's edited", async ({ page }) => {
  sql(`update recipes set title = 'Lemon herb roast chicken with crispy potatoes, charred broccolini and a big spoon of salsa verde' where id = ${id()}`);
  const d = await sheet(page);
  const name = d.getByRole("textbox", { name: "Recipe name" });
  const h = async () => (await name.boundingBox())!.height;
  expect(await h()).toBeLessThanOrEqual(53);
  const [p, t, k] = [(await d.locator("[data-recipe-photo]").boundingBox())!, (await name.boundingBox())!, (await d.getByRole("button", { name: /^Edit calories/ }).boundingBox())!];
  expect(Math.abs(p.y + p.height / 2 - (t.y + k.y + k.height - 8) / 2), "centred on each other").toBeLessThanOrEqual(6);
  await name.click();
  expect(await h()).toBeGreaterThan(60);
  await name.blur();
  expect(await h()).toBeLessThanOrEqual(53);
});

test("R9-r3 an ingredient with no amount says 'Amount', lines up with the rest, and takes one", async ({ page }) => {
  sql(`update ingredients set raw = 'garlic', name = 'garlic', quantity = null, unit = null where recipe_id = ${id()} and raw like '%garlic'`);
  const d = await sheet(page);
  const row = d.getByRole("listitem").nth(2);
  const amount = row.getByRole("textbox", { name: "Amount" });
  await expect(amount).toHaveAttribute("placeholder", "Amount");
  expect(await amount.evaluate((e) => getComputedStyle(e).backgroundColor), "looks like a field").not.toBe("rgba(0, 0, 0, 0)");
  expect(await amount.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  const xs = await d.getByRole("textbox", { name: "Ingredient" }).evaluateAll((els) => els.slice(0, 5).map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(1);
  await amount.fill("3 cloves");
  await amount.press("Enter");
  await expect.poll(raws).toContain("3 cloves garlic");
});

test("R9-r4 calories are edited from the sheet, and the sheet follows at once", async ({ page }) => {
  const d = await sheet(page);
  await d.getByRole("button", { name: /^Edit calories/ }).click();
  const c = page.getByRole("dialog", { name: "Calories" });
  await expect(c).toBeVisible();
  const b = (await c.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  await c.getByLabel("kcal").first().fill("432");
  await c.getByLabel("kcal").first().press("Enter");
  await expect.poll(() => sql(`select round(calories) || ' ' || nutrition_source from recipes where id = ${id()}`)).toBe("432 manual");
  await expect(d.getByText(/^432 kcal/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(c).toHaveCount(0);
  await expect(d, "Escape closes only the top one").toBeVisible();
});

test("R9-r5 meals are changed from the sheet; the last one can't be taken off", async ({ page }) => {
  const d = await sheet(page);
  await d.getByRole("button", { name: /^Meals: lunch, dinner/ }).click();
  const m = page.getByRole("dialog", { name: "Meals" });
  await expect(m.getByRole("button", { name: "Dinner" })).toBeDisabled();
  await m.getByRole("button", { name: "Snack" }).click();
  await expect.poll(() => sql(`select array_to_string(meal_periods, ',') from recipes where id = ${id()}`)).toBe("main,snack");
  await page.keyboard.press("Escape");
  await expect(m).toHaveCount(0);
  await expect(d, "Escape closes only the top one").toBeVisible();
  await expect(d.getByRole("button", { name: /^Meals: lunch, dinner, snack/ })).toBeVisible();
});

test("R9-r6 the photo is placed and zoomed in its circle from the sheet", async ({ page }) => {
  sql(`update recipes set image_url = '${RED}' where id = ${id()}`);
  const d = await sheet(page);
  await d.getByRole("button", { name: "Change photo" }).click();
  const p = page.getByRole("dialog", { name: "Photo" });
  await p.getByRole("slider", { name: "Zoom" }).fill("2");
  const b = (await p.getByRole("img", { name: /^Photo in its circle/ }).boundingBox())!;
  await page.mouse.move(b.x + 100, b.y + 100);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + 100, { steps: 4 });
  await page.mouse.up();
  await p.getByRole("button", { name: "Save photo" }).click();
  await expect(p).toHaveCount(0);
  const [x, zoom] = sql(`select photo_focus_x, photo_zoom from recipes where id = ${id()}`).split("|").map(Number);
  expect(zoom).toBe(2);
  expect(x).toBeGreaterThan(55);
  expect(await d.locator("[data-recipe-photo] img").evaluate((e) => (e as HTMLElement).style.transform)).toBe("scale(2)");
});

test("R9-r7 a swap is added on the line being edited, renamed and removed; removing the chosen one keeps the ingredient", async ({ page }) => {
  const d = await sheet(page);
  await d.getByRole("textbox", { name: "Ingredient" }).first().click();
  const add = d.getByRole("listitem").first().getByRole("textbox", { name: "Add a swap" });
  await add.fill("600 g tofu");
  await add.press("Enter");
  await expect.poll(raws).toContain("600 g tofu (off)");
  const choice = d.getByRole("button", { name: /whole chicken/, expanded: false });
  await choice.click();
  await expect(d.getByRole("group", { name: "Choose one" }).getByRole("button")).toHaveCount(2);
  const edit = (await d.getByRole("button", { name: "Edit swaps" }).boundingBox())!;
  expect(edit.x + edit.width, "on screen, not clipped").toBeLessThanOrEqual(page.viewportSize()!.width - 8);
  await d.getByRole("button", { name: "Edit swaps" }).click();
  await d.getByRole("textbox", { name: "Option" }).nth(1).fill("500 g tofu");
  await d.getByRole("textbox", { name: "Option" }).nth(1).press("Enter");
  await expect.poll(raws).toContain("500 g tofu (off)");
  await d.getByRole("button", { name: /^Remove whole chicken/ }).click();
  await expect.poll(raws).toMatch(/500 g tofu$/);
  expect(raws()).not.toContain("chicken");
  await d.getByRole("button", { name: "Undo" }).click();
  await expect.poll(raws).toMatch(/^1 whole chicken.*500 g tofu \(off\)$/);
});

test("R9-r8 deleting asks first, then goes back to the wheel", async ({ page }) => {
  const d = await sheet(page);
  const was = id();
  await d.getByRole("button", { name: "Delete recipe" }).click();
  const c = page.getByRole("dialog", { name: "Delete this recipe?" });
  await c.getByRole("button", { name: "Keep it" }).click();
  expect(sql(`select count(*) from recipes where id = ${was}`)).toBe("1");
  await d.getByRole("button", { name: "Delete recipe" }).click();
  await c.getByRole("button", { name: "Delete recipe" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sql(`select count(*) from recipes where id = ${was}`)).toBe("0");
  await expect(page).toHaveURL(/view=recipes/);
});

test("R9-g1 groceries is blue past its edges, with no frosted strip, and Delete is a rounded rectangle (round 10)", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  // What the iPhone app adds behind the clock.
  await page.addStyleTag({ content: `html::before{content:"";position:fixed;inset:0 0 auto 0;height:47px;z-index:25;background:rgb(255 255 255/.92);backdrop-filter:blur(20px)}` });
  const look = await page.evaluate(() => {
    const [h, b, s] = [getComputedStyle(document.documentElement), getComputedStyle(document.body), getComputedStyle(document.documentElement, "::before")];
    return [h.backgroundColor, b.backgroundColor, s.backgroundColor, s.backdropFilter, h.overscrollBehaviorY];
  });
  expect(look).toEqual([SKY, SKY, SKY, "none", "none"]);
  const row = (await page.locator("li").filter({ has: page.getByRole("checkbox") }).first().boundingBox())!;
  await page.mouse.move(row.x + 250, row.y + 22);
  await page.mouse.down();
  await page.mouse.move(row.x + 130, row.y + 22, { steps: 6 });
  const del = page.getByText("Delete", { exact: true });
  const tile = (await del.boundingBox())!;
  const r = await del.evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius));
  expect(r).toBeGreaterThanOrEqual(8);
  expect(r, "not a pill").toBeLessThan(tile.height / 2 - 4);
  await page.mouse.up();
  await expect(page.locator("[data-undo]")).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(page.locator("[data-undo]"), "still time to undo").toBeVisible();
  await page.waitForTimeout(1600);
  await expect(page.locator("[data-undo]")).toHaveCount(0);
});

test("R9-g2 back on Plan, the page is white again", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/groceries?list=week&${DS}`);
  await page.getByRole("link", { name: "Plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
});
