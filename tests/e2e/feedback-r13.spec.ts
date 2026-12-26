/**
 * Feedback round 13 (2026-12-26, a voice call): "the add ingredient should be aligned with the left side ... do an example
 * with the amount", "if it's like a repeat, it shouldn't count as a new thing", "macros can be a little bit more prominent",
 * "make it easier to half and double ... quadruple", the swap sheet "should show up in the color that it is ... and have a
 * photo", and Skipped laid out "the way it looks in Made ... instead of the rating, it's a Make Today button".
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery, weekTab } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const SHOTS = process.env.R13_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const PIXEL = (color: string) => `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2280%22 height=%2280%22%3E%3Crect width=%2280%22 height=%2280%22 fill=%22${color}%22/%3E%3C/svg%3E`;
const card = (page: Page, key: string) => page.locator(`[data-meal-card="${sql(`select id from plan_meals where plan_key = '${key}'`)}"]`);
const lines = (title: string) => sql(`select string_agg(i.raw, '; ' order by i.position) from ingredients i join recipes r on r.id = i.recipe_id where i.selected and r.title = '${title}'`);
const recipeOf = (key: string) => sql(`select recipe_id from plan_meals where plan_key = '${key}'`);

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
}
async function openCard(page: Page, key: string) {
  const c = card(page, key);
  const toggle = c.locator("[data-meal-toggle]");
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 500 });
  }).toPass();
  return c;
}
/** A recipe's sheet, from Plan's Made list. */
async function sheet(page: Page) {
  sql("update plan_meals set status = 'done' where plan_key = 'mon-lunch'");
  await plan(page);
  await weekTab(page, "Made");
  await page.getByRole("tabpanel").getByRole("listitem").first().getByRole("button").first().click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("textbox", { name: "Amount" }).first()).toBeVisible();
  return d;
}
const SALAD = "150 g chicken breast, cooked; 60 g farro, dry; 100 g cucumber; 15 ml olive oil (1 tbsp)";
const salad = () => sql(`select string_agg(raw, '; ' order by position) from ingredients where selected and recipe_id = ${recipeOf("mon-lunch")}`);

test("R13-1 add ingredient sits at the left edge with an example that has the amount; one field takes both", async ({ page }) => {
  const d = await sheet(page);
  const add = d.getByRole("textbox", { name: "Add an ingredient" });
  await expect(add).toHaveAttribute("placeholder", /\d+ \w+ \w+/);
  const plus = (await add.locator("xpath=..").locator("svg").boundingBox())!;
  const amount = (await d.getByRole("textbox", { name: "Amount" }).first().boundingBox())!;
  expect(Math.abs(plus.x - amount.x)).toBeLessThanOrEqual(1);
  expect(await add.evaluate((e: HTMLInputElement) => {
    const c = document.createElement("canvas").getContext("2d")!;
    c.font = getComputedStyle(e).font;
    return c.measureText(e.placeholder).width <= e.clientWidth;
  }), "the example fits").toBe(true);
  await shot(page, "add-ingredient");
  await add.fill("2 tbsp tahini");
  await add.press("Enter");
  await expect.poll(salad).toBe(`${SALAD}; 2 tbsp tahini`);
  await expect(d.getByRole("textbox", { name: "Amount" }).last()).toHaveValue("2 tbsp");
});

test("R13-2 in the sheet: half, double and quadruple change every amount and the servings; Undo puts them back", async ({ page }) => {
  sql(`update recipes set servings = 2, calories = 520, nutrition_source = 'manual' where id = ${recipeOf("mon-lunch")}`);
  const d = await sheet(page);
  await d.getByRole("button", { name: "Double the amounts" }).click();
  await expect(d.getByRole("textbox", { name: "Amount" }).first()).toHaveValue("300 g");
  await expect(d.getByRole("group", { name: "Servings" })).toContainText("4 servings");
  await expect(d.getByText(/^520 kcal/), "a serving is the same size").toBeVisible();
  await expect.poll(salad).toBe("300 g chicken breast, cooked; 120 g farro, dry; 200 g cucumber; 30 ml olive oil (2 tbsp)");
  await d.getByRole("button", { name: "Undo" }).click();
  await expect.poll(salad).toBe(SALAD);
  await expect(d.getByRole("group", { name: "Servings" })).toContainText("2 servings");
  await d.getByRole("button", { name: "Halve the amounts" }).click();
  await expect.poll(salad).toContain("75 g chicken breast, cooked; 30 g farro");
  await expect(d.getByRole("button", { name: "Quadruple the amounts" })).toBeEnabled();
  await d.getByRole("button", { name: "Quadruple the amounts" }).click();
  await expect.poll(salad).toContain("300 g chicken breast, cooked; 120 g farro");
  await expect.poll(() => sql(`select servings || ' ' || round(calories) from recipes where id = ${recipeOf("mon-lunch")}`)).toBe("4 520");
});

test("R13-3 on an open Plan card: one tap changes the amounts, voice mode reads them, and Undo works", async ({ page }) => {
  await plan(page);
  const c = await openCard(page, "wed-dinner");
  await expect(c.getByRole("button", { name: "Double the amounts" })).toBeVisible();
  await c.getByRole("button", { name: "Double the amounts" }).click();
  await expect(c).toContainText("600 g");
  if (SHOTS) await c.evaluate((e) => window.scrollTo(0, window.scrollY + e.getBoundingClientRect().top - 40));
  await shot(page, "plan-card-doubled");
  await expect(page.getByText("Doubled the amounts")).toBeVisible();
  const id = sql("select id from plan_meals where plan_key = 'wed-dinner'");
  const cook = await page.context().newPage();
  await cook.goto(`/cook/${id}?${DS}`);
  await expect(cook.getByText(/600 g/).first()).toBeAttached();
  await cook.close();
  await page.locator("[data-toast-undo]").click();
  await expect(c).toContainText("300 g");
  await expect(c).not.toContainText("600 g");
});

test("R13-4 half of a recipe for one: the card's calories are halved too, and come back with Undo", async ({ page }) => {
  await plan(page);
  const c = await openCard(page, "wed-dinner");
  await c.getByRole("button", { name: "Halve the amounts" }).click();
  await expect(c.getByText(/^230 kcal/)).toBeVisible();
  await page.locator("[data-toast-undo]").click();
  await expect(c.getByText(/^460 kcal/)).toBeVisible();
});

test("R13-5 macros on a card: four bold numbers in the darkest ink, none cut off", async ({ page }) => {
  await plan(page);
  const m = card(page, "wed-dinner").locator("[data-meal-macros]");
  await expect(m).toHaveText(/460 kcal.*37 g protein.*16 g fat.*7 g fiber/);
  const look = await m.locator("> span > span:first-child").evaluateAll((all) => all.map((e) => {
    const s = getComputedStyle(e);
    return { size: parseFloat(s.fontSize), weight: Number(s.fontWeight), color: s.color, fits: e.scrollWidth <= e.clientWidth };
  }));
  expect(look).toHaveLength(4);
  for (const l of look) expect(l).toEqual({ size: 17, weight: 600, color: "rgb(34, 34, 34)", fits: true });
  await shot(page, "macros");
});

test("R13-6 a dish whose name is on the wheel already isn't offered or added again", async ({ page }) => {
  sql("insert into lists (name) values ('Rotation')");
  sql(`insert into list_recipes (list_id, recipe_id) select l.id, ${recipeOf("mon-dinner")} from lists l where l.name = 'Rotation'`);
  const saved = () => sql("select count(*) from list_recipes l join lists on lists.id = l.list_id where lists.name = 'Rotation'");
  expect(recipeOf("wed-dinner"), "the same dish, another recipe").not.toBe(recipeOf("mon-dinner"));
  sql("update plan_meals set status = 'done' where plan_key in ('wed-dinner', 'tue-dinner')");
  await plan(page);
  const rate = async (title: string) => {
    await weekTab(page, "Made");
    await page.getByRole("button", { name: `Rate: ${title}` }).click();
    await page.getByRole("radio", { name: "5 stars" }).click();
    await page.getByRole("button", { name: "Done" }).click();
  };
  await rate("Black bean and sweet potato tacos");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await rate("Chicken and broccoli");
  await page.getByRole("button", { name: "Add to wheel" }).click();
  await expect.poll(saved).toBe("2");
});

test("R13-7 a wheel recipe that's in the plan already isn't offered as a swap for another meal", async ({ page }) => {
  sql("insert into lists (name) values ('Rotation')");
  sql(`insert into list_recipes (list_id, recipe_id) select l.id, r from lists l, unnest(array[${recipeOf("tue-dinner")}, (select id from recipes where title = 'Spicy peanut noodles')]) r where l.name = 'Rotation'`);
  await plan(page);
  await card(page, "thu-lunch").getByRole("button", { name: "Swap" }).press("Enter");
  const d = page.getByRole("dialog");
  await expect(d.getByText("Spicy peanut noodles")).toBeVisible();
  await expect(d.getByText("Chicken and broccoli", { exact: true })).toHaveCount(0);
});

const COLOR = { breakfast: "rgb(251, 218, 221)", lunch: "rgb(251, 218, 221)", snack: "rgb(221, 232, 208)", dinner: "rgb(232, 216, 238)" };
test("R13-8 the swap sheet shows every meal in its own colour, with a round photo when the dish has one, from any week", async ({ page }) => {
  // The photo is on another recipe with the same name.
  sql("insert into recipes (title) values ('Overnight oats with chia'), ('Turkey taco skillet')");
  sql(`insert into photos (recipe_id, storage_path, url) select max(id), 'x', '${PIXEL("%23b98a5e")}' from recipes where title in ('Overnight oats with chia', 'Turkey taco skillet') and tags = '{}' group by title`);
  sql("update plan_meals set title = 'Cheese and pear ' || plan_key where period = 'snack'");
  for (const [period, color] of Object.entries(COLOR)) {
    await plan(page);
    await card(page, `thu-${period}`).getByRole("button", { name: "Swap" }).press("Enter");
    const options = page.getByRole("dialog").locator("[data-swap-option] > button");
    await expect(options.first()).toBeVisible();
    for (const o of await options.all()) await expect(o).toHaveCSS("background-color", color);
    const dish = { breakfast: "Overnight oats with chia", dinner: "Turkey taco skillet" }[period];
    if (dish) await expect(options.filter({ hasText: dish }).locator("img")).toBeVisible();
    await shot(page, `swap-${period}`);
  }
});

test("R13-9 Skipped is laid out like Made: photo, name, then a small Make today where the rating is; undo stays", async ({ page }) => {
  sql("update plan_meals set status = 'skipped' where plan_key in ('mon-lunch', 'fri-dinner')");
  sql("update plan_meals set status = 'done' where plan_key = 'mon-dinner'");
  await plan(page);
  const where = async (tab: "Skipped" | "Made", button: RegExp) => {
    const p = await weekTab(page, tab);
    await expect(p.getByRole("heading", { name: "This week" })).toBeVisible();
    const li = p.getByRole("listitem").first();
    const [row, b] = [(await li.boundingBox())!, (await li.getByRole("button", { name: button }).boundingBox())!];
    await shot(page, tab.toLowerCase());
    return { left: row.x, right: b.x + b.width };
  };
  const made = await where("Made", /^Rate/);
  const skipped = await where("Skipped", /^Make today/);
  expect(Math.abs(made.right - skipped.right)).toBeLessThanOrEqual(1);
  expect(made.left).toBe(skipped.left);
  await expect(page.getByRole("listitem").filter({ hasText: "Miso salmon" }).getByRole("button", { name: "Undo skip" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("R13-10 pasting the same reply twice adds nothing", async ({ page }) => {
  const weeks = () => sql("select count(*) from plan_weeks");
  const meals = sql("select count(*) from plan_meals");
  const raw = sql("select raw from plan_weeks");
  await pinClock(page);
  await page.goto(`/plan/import?${DS}`);
  const box = page.getByRole("textbox", { name: "Claude's reply" });
  await expect(async () => {
    if (!(await box.isVisible())) await page.getByRole("button", { name: /paste/i }).first().click();
    await expect(box).toBeVisible({ timeout: 500 });
  }).toPass();
  await box.fill(raw);
  await page.getByRole("button", { name: "Add to plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  expect(weeks()).toBe("1");
  expect(sql("select count(*) from plan_meals")).toBe(meals);
});
