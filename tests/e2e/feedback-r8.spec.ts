/**
 * Feedback round 8 (2026-12-23). Contract:
 *  Plan log: region "Earlier this week", one listitem per made or skipped meal: a button with the title, then stars (rated),
 *   img "Made" or img "Skipped". Tapped, it opens: "Open recipe", and "Move to today" (skipped) or "Rate" (made).
 *  Groceries: a swap never touches the list. Claude's items, then heading "My items" with hers and the blank line last.
 *   Clear takes Claude's only. A new import keeps hers.
 *  Recipe sheet: no Edit button; textbox "Recipe name", "Amount", "Ingredient", "Step"; stepper in group "Servings"; a slot
 *   with choices is a plain row whose button opens group "Choose one".
 *  About me: label above value, roomy like Headspace's choice screen; the first goal and "+N more".
 *  "Recipes I don't like" are cards. Additional notes is as tall as the two boxes above it.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const box = async (l: Locator) => (await l.boundingBox())!;
const CLEAR = "rgba(0, 0, 0, 0)";
const bg = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);

/* ------------------------------------------------------------------- log --- */
const log = (page: Page) => page.getByRole("region", { name: "Earlier this week" });
const row = (page: Page, title: string) => log(page).getByRole("listitem").filter({ hasText: title });
async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
}
function history() {
  sql("update plan_meals set status = 'done', acted_at = now(), rating = 4, title = 'Rated lunch' where plan_key = 'mon-lunch'");
  sql("update plan_meals set status = 'done', acted_at = now(), title = 'Unrated dinner' where plan_key = 'mon-dinner'");
  sql("update plan_meals set status = 'skipped', acted_at = now(), title = 'Skipped lunch' where plan_key = 'tue-lunch'");
}

test("R8-1 'a log of the things you made and the things you skipped': item, then a check, its rating, or a skipped sign; plain", async ({ page }) => {
  history();
  await plan(page);
  await expect(log(page).getByRole("listitem")).toHaveCount(3);
  await expect(row(page, "Rated lunch").getByRole("img", { name: "4 out of 5 stars" })).toBeVisible();
  await expect(row(page, "Unrated dinner").getByRole("img", { name: "Made", exact: true })).toBeVisible();
  await expect(row(page, "Skipped lunch").getByRole("img", { name: "Skipped", exact: true })).toBeVisible();
  // "much subtler": no card behind a row, no buttons until one is tapped, text smaller than a meal card's.
  for (const t of ["Rated lunch", "Skipped lunch"]) expect(await bg(row(page, t))).toBe(CLEAR);
  await expect(log(page).getByRole("button")).toHaveCount(3);
  const [title, mark] = [await box(row(page, "Rated lunch").getByText("Rated lunch")), await box(row(page, "Rated lunch").getByRole("img"))];
  expect(mark.x, "the sign comes after the item").toBeGreaterThan(title.x);
  await expect(page.getByRole("region", { name: "Skipped meals" })).toHaveCount(0);
  expect((await box(log(page))).y, "under the plan").toBeGreaterThan((await box(page.locator("article").last())).y);
});

test("R8-2 a skipped one opens to 'Open recipe' and 'Move to today'; moved, it leaves the log, and Undo brings it back", async ({ page }) => {
  history();
  await plan(page);
  await row(page, "Skipped lunch").getByRole("button", { name: /Skipped lunch/ }).click();
  await expect(row(page, "Skipped lunch").getByRole("button", { name: "Open recipe" })).toBeVisible();
  await row(page, "Skipped lunch").getByRole("button", { name: "Move to today" }).click();
  await expect(row(page, "Skipped lunch")).toHaveCount(0);
  await expect(page.locator("article", { hasText: "Skipped lunch" })).toBeVisible();
  await expect.poll(() => sql("select status || ' ' || date from plan_meals where title = 'Skipped lunch'")).toBe("queued 2026-12-16");
  await page.locator("[data-toast-undo]").click();
  await expect(row(page, "Skipped lunch")).toBeVisible();
  await expect.poll(() => sql("select status || ' ' || date from plan_meals where title = 'Skipped lunch'")).toBe("skipped 2026-12-15");
});

test("R8-3 'Open recipe' opens it in the bottom sheet, with ingredients and steps; closing comes back to Plan", async ({ page }) => {
  history();
  await plan(page);
  await row(page, "Skipped lunch").getByRole("button", { name: /Skipped lunch/ }).click();
  await row(page, "Skipped lunch").getByRole("button", { name: "Open recipe" }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("tab", { name: "Ingredients" })).toBeVisible();
  await expect(d.getByRole("textbox", { name: "Ingredient" }).first()).toBeVisible();
  await d.getByRole("tab", { name: "Steps" }).click();
  await expect(d.getByRole("textbox", { name: "Step" }).first()).toHaveValue(/Cook farro/);
  await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toHaveCount(0);
  await expect(log(page)).toBeVisible();
});

test("R8-4 marking a meal made or skipped adds it to the log at once, without a reload, and a rating shows there", async ({ page }) => {
  await plan(page);
  await expect(log(page)).toHaveCount(0);
  const first = page.locator("article").first();
  const name = (await first.locator("[data-meal-title]").innerText()).trim();
  await first.getByRole("button", { name: "Made it" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("radio").nth(2).click();
  await d.getByRole("button", { name: "Done" }).click();
  await expect(d).toHaveCount(0);
  await expect(row(page, name).getByRole("img", { name: "3 out of 5 stars" })).toBeVisible();
  // It can be changed from the log.
  await row(page, name).getByRole("button", { name: new RegExp(name) }).click();
  await row(page, name).getByRole("button", { name: "Rate" }).click();
  await expect(page.getByRole("dialog").getByRole("radio").nth(2)).toHaveAttribute("aria-checked", "true");
});

/* ------------------------------------------------------------- groceries --- */
const list = () => sql("select string_agg(name || '|' || checked, ';' order by position, id) from grocery_items");
async function groceries(page: Page) {
  await pinClock(page);
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
}
const addOwn = async (page: Page, text: string) => {
  const add = page.getByLabel("Add to list");
  await add.fill(text);
  await add.press("Enter");
  await expect(page.getByRole("checkbox", { name: text })).toBeVisible();
};

test("R8-5 'it doesn't need to update your grocery list if you're swapping things'", async ({ page }) => {
  sql("update plan_meals set title = 'Friday farro salad' where plan_key = 'fri-lunch'");
  const before = list();
  await plan(page);
  const card = page.locator("article", { hasText: "Friday farro salad" });
  await card.locator("[data-meal-toggle]").click();
  await card.getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Tuna white bean tartine/ }).click();
  await expect.poll(() => sql("select status from plan_meals where title = 'Friday farro salad'")).toBe("swapped");
  await expect(page.locator("[data-toast-undo]")).toBeVisible();
  await expect(page.getByText(/groceries/i).filter({ hasText: /updated/i })).toHaveCount(0);
  expect(list()).toBe(before);
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => sql("select status from plan_meals where title = 'Friday farro salad'")).toBe("queued");
  expect(list()).toBe(before);
});

test("R8-6 two sections: Claude's list, then 'My items' with hers and the blank line at the very end", async ({ page }) => {
  await groceries(page);
  await addOwn(page, "Oat milk");
  const mine = page.getByRole("heading", { name: "My items" });
  const y = async (l: Locator) => (await box(l)).y;
  expect(await y(mine)).toBeGreaterThan(await y(page.getByRole("checkbox", { name: /farro/ })));
  expect(await y(page.getByRole("checkbox", { name: "Oat milk" }))).toBeGreaterThan(await y(mine));
  const add = page.getByLabel("Add to list");
  expect(await y(add)).toBeGreaterThan(await y(page.getByRole("checkbox", { name: "Oat milk" })));
  await expect(add).toBeFocused();
  // The blank line looks like the next line: its bullet is under the others.
  const [a, b] = [await box(page.locator("[data-add-bullet]")), await box(page.getByRole("checkbox", { name: "Oat milk" }).locator("span").first())];
  expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(1);
  // Ticked, an item stays in its own section, last.
  await page.getByRole("checkbox", { name: /chicken breast/ }).click();
  await expect.poll(async () => (await y(page.getByRole("checkbox", { name: /chicken breast/ }))) > (await y(page.getByRole("checkbox", { name: /farro/ })))).toBe(true);
  expect(await y(page.getByRole("checkbox", { name: /chicken breast/ }))).toBeLessThan(await y(mine));
});

test("R8-7 Clear empties Claude's list and leaves hers; Undo puts it back", async ({ page }) => {
  await groceries(page);
  await addOwn(page, "Paper towels");
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Paper towels" })).toBeVisible();
  await expect.poll(() => sql("select string_agg(name, ';') from grocery_items")).toBe("Paper towels");
  await expect(page.getByRole("button", { name: "Clear" })).toBeDisabled();
  await page.locator("[data-undo]").click();
  await expect(page.getByRole("checkbox")).toHaveCount(6);
});

test("R8-8 'so that part doesn't get wiped': next week's import replaces Claude's items and keeps hers", async ({ page }) => {
  await groceries(page);
  await addOwn(page, "Dish soap");
  await addOwn(page, "Birthday candles");
  await page.getByRole("checkbox", { name: "Birthday candles" }).click();
  await expect.poll(() => sql("select checked from grocery_items where name = 'Birthday candles'")).toBe("t");
  const reply = { format: "recipe-box/week@1", week_of: "2026-12-21", targets: { calories: 1900, protein_g: 140, fat_g: 60, fiber_g: 30 },
    meals: [{ id: "mon-dinner", date: "2026-12-21", period: "dinner", title: "Lentil stew", servings: 1, minutes: 25, ingredients: ["150 g red lentils"], steps: ["Simmer."], macros: { calories: 500, protein_g: 30, carbs_g: 60, fat_g: 9, fiber_g: 15 }, alternates: [] }],
    groceries: [{ aisle: "Pantry", item: "red lentils", amount: "150 g" }] };
  await page.goto(`/plan/import?${DS}`);
  await page.getByRole("button", { name: /Paste Claude's reply/ }).click();
  await page.getByRole("textbox", { name: "Claude's reply" }).fill("```json\n" + JSON.stringify(reply) + "\n```");
  await page.getByRole("button", { name: "Import week" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await groceries(page);
  await expect(page.getByRole("checkbox", { name: /red lentils/ })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Dish soap" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /farro/ })).toHaveCount(0);
  // What she already bought last week doesn't come along.
  await expect(page.getByRole("checkbox", { name: "Birthday candles" })).toHaveCount(0);
  expect((await box(page.getByRole("checkbox", { name: "Dish soap" }))).y).toBeGreaterThan((await box(page.getByRole("heading", { name: "My items" }))).y);
});

/* ---------------------------------------------------------- recipe sheet --- */
const DISH = "Lemon herb roast chicken";
const id = () => sql(`select id from recipes where title like 'Lemon herb%'`);
function choices() {
  sql(`update ingredients set raw = '600 g chicken thighs', name = 'chicken thighs', slot = 'bird' where id = (select min(id) from ingredients where recipe_id = ${id()})`);
  sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) select recipe_id, '600 g butternut squash', 'butternut squash', 'bird', false, position from ingredients where raw = '600 g chicken thighs'`);
}
async function sheet(page: Page) {
  sql(`update recipes set meal_periods = '{}' where id <> ${id()}`);
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  await picked.waitFor();
  if (!(await picked.getAttribute("aria-label"))?.includes("Lemon")) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await picked.click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("textbox", { name: "Ingredient" }).first()).toBeVisible();
  await page.waitForTimeout(600);
  return d;
}
const raws = () => sql(`select string_agg(raw, ';' order by position, id) from ingredients where recipe_id = ${id()}`);

test("R8-9 'the multiple ingredient one is styled so differently': a choice row looks like every other row", async ({ page }) => {
  choices();
  const d = await sheet(page);
  const pick = d.getByRole("button", { name: /chicken thighs/ });
  const plain = d.getByRole("textbox", { name: "Ingredient" }).first();
  const look = (l: Locator) => l.evaluate((e) => { const s = getComputedStyle(e); return [s.fontSize, s.fontWeight, s.color, s.backgroundColor].join("|"); });
  expect(await look(pick)).toBe(await look(plain));
  const text = pick.getByText("chicken thighs");
  expect(Math.abs((await box(text)).x - (await box(plain)).x), "same column").toBeLessThanOrEqual(1);
  const h = (l: Locator) => box(l).then((b) => b.height);
  expect(Math.abs((await h(d.getByRole("listitem").filter({ hasText: "chicken thighs" }))) - (await h(d.getByRole("listitem").filter({ has: page.getByRole("textbox", { name: "Ingredient" }) }).first()))), "same height").toBeLessThanOrEqual(2);
  await expect(d.getByRole("group", { name: "Choose one" })).toBeHidden();
  await pick.click();
  const g = d.getByRole("group", { name: "Choose one" });
  await expect(g.getByRole("button")).toHaveCount(2);
  for (const b of await g.getByRole("button").all()) { expect(await bg(b), "no pill").toBe(CLEAR); expect((await box(b)).height).toBeGreaterThanOrEqual(44); }
  await g.getByRole("button", { name: /butternut squash/ }).click();
  await expect(d.getByRole("group", { name: "Choose one" })).toBeHidden();
  await expect(d.getByRole("button", { name: /butternut squash/ })).toBeVisible();
  await expect.poll(() => sql("select raw from ingredients where slot = 'bird' and selected")).toBe("600 g butternut squash");
});

test("R8-10 'make it so it's always editable': no Edit button; name, amount, ingredient and step save where they are", async ({ page }) => {
  const d = await sheet(page);
  await expect(d.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  const name = d.getByRole("textbox", { name: "Recipe name" });
  await expect(name).toHaveValue(DISH);
  await name.fill("Lemon herb chicken");
  const at = d.getByRole("listitem").filter({ has: page.locator("input, textarea") });
  const garlic = at.nth(2);
  await expect(garlic.getByRole("textbox", { name: "Ingredient" })).toHaveValue("garlic");
  await garlic.getByRole("textbox", { name: "Amount" }).fill("6 cloves");
  await garlic.getByRole("textbox", { name: "Ingredient" }).fill("smoked garlic");
  await d.getByRole("tab", { name: "Steps" }).click();
  await d.getByRole("textbox", { name: "Step" }).first().fill("Heat the oven to 230C.");
  await d.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => sql(`select title from recipes where id = ${id()}`)).toBe("Lemon herb chicken");
  await expect.poll(raws).toContain("6 cloves smoked garlic");
  expect(raws().split(";")).toHaveLength(5);
  await expect.poll(() => sql(`select split_part(method, chr(10), 1) from recipes where id = ${id()}`)).toBe("Heat the oven to 230C.");
  expect(sql(`select array_length(string_to_array(method, chr(10)), 1) from recipes where id = ${id()}`)).toBe("4");
});

test("R8-11 the last line of each tab is blank: typing there adds; emptying a line removes it, with Undo", async ({ page }) => {
  const d = await sheet(page);
  const add = d.getByRole("textbox", { name: "Add an ingredient" });
  await add.fill("2 sprigs thyme");
  await add.press("Enter");
  await expect.poll(raws).toMatch(/2 sprigs thyme$/);
  const garlic = d.getByRole("listitem").filter({ has: page.locator("input, textarea") }).nth(2);
  await garlic.getByRole("textbox", { name: "Ingredient" }).fill("");
  await garlic.getByRole("textbox", { name: "Ingredient" }).blur();
  await expect.poll(raws).not.toContain("garlic");
  await d.getByRole("button", { name: "Undo" }).click();
  await expect.poll(raws).toContain("4 cloves garlic");
  expect(raws().split(";").indexOf("4 cloves garlic"), "back in its place").toBe(2);
  await d.getByRole("tab", { name: "Steps" }).click();
  const step = d.getByRole("textbox", { name: "Add a step" });
  await step.fill("Eat.");
  await step.press("Enter");
  await expect.poll(() => sql(`select method from recipes where id = ${id()}`)).toMatch(/Rest 10 min\.\nEat\.$/);
});

test("R8-12 typing isn't lost when the sheet is swiped down, tapped away or closed with Escape", async ({ page }) => {
  for (const [how, title] of [["swipe", "Lemon herb one"], ["backdrop", "Lemon herb two"], ["Escape", "Lemon herb three"]]) {
    const d = await sheet(page);
    await d.getByRole("textbox", { name: "Recipe name" }).fill(title);
    const b = await box(d);
    if (how === "swipe") {
      await page.mouse.move(b.x + b.width / 2, b.y + 20);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width / 2, b.y + 20 + 30 * i);
      await page.mouse.up();
    } else if (how === "backdrop") await page.mouse.click(b.x + b.width / 2, b.y - 30);
    else await page.keyboard.press("Escape");
    await expect(d, how).toHaveCount(0);
    await expect.poll(() => sql(`select title from recipes where id = ${id()}`), how).toBe(title);
  }
});

test("R8-13 '4 servings doesn't look like it's editable': a stepper; the calories follow, for a fixed total too", async ({ page }) => {
  sql(`update recipes set calories = 400, protein_g = 40, fat_g = 20, nutrition_source = 'manual' where id = ${id()}`);
  const d = await sheet(page);
  const s = d.getByRole("group", { name: "Servings" });
  await expect(s).toContainText("4 servings");
  const more = s.getByRole("button", { name: "More servings" });
  expect((await box(more)).height).toBeGreaterThanOrEqual(44);
  expect((await box(more)).width).toBeGreaterThanOrEqual(44);
  await expect(d.getByText("400 kcal")).toBeVisible();
  for (let i = 0; i < 4; i++) await more.click();
  await expect(s).toContainText("8 servings");
  await expect(d.getByText("200 kcal")).toBeVisible();
  await expect.poll(() => sql(`select servings || ' ' || round(calories) from recipes where id = ${id()}`)).toBe("8 200");
  await page.waitForTimeout(800);
  await expect(d.getByText("200 kcal"), "still right once saved").toBeVisible();
});

test("R8-14 photo, meals and deleting can still be reached, and one shape of pill is left", async ({ page }) => {
  choices();
  const d = await sheet(page);
  const shapes = await d.locator("*").evaluateAll((els) => [...new Set(els.filter((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.backgroundColor !== "rgba(0, 0, 0, 0)" && r.height >= 20 && r.height <= 60 && r.width > r.height * 1.3 && (e.textContent ?? "").trim(); }).map((e) => (parseFloat(getComputedStyle(e).borderTopLeftRadius) >= e.getBoundingClientRect().height / 2 ? "pill" : "other")))]);
  expect(shapes).toEqual(["pill"]);
  // Round 9: "Photos, meals, and more, we do not need to": each is reached from the sheet itself.
  await expect(d.getByRole("link", { name: "Photo, meals and more" })).toHaveCount(0);
  await expect(d.getByRole("button", { name: /^Meals: lunch, dinner/ })).toBeEnabled();
  await expect(d.getByRole("button", { name: "Delete recipe" })).toBeVisible();
});

/* ------------------------------------------------------------- your week --- */
async function week(page: Page, saved?: unknown) {
  await pinClock(page);
  await page.addInitScript((v) => { if (v && !localStorage.getItem("recipe-box:week-checkin@1")) localStorage.setItem("recipe-box:week-checkin@1", v); }, saved ? JSON.stringify(saved) : "");
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Your week" })).toBeVisible();
  await page.getByRole("button", { name: "About me", exact: true }).click();
  await page.waitForTimeout(450);
}
const ALL = { goals: ["Lose fat", "Build muscle", "More energy", "Maintain"], otherGoal: "Half marathon", activity: "Active", weight: "138", prefs: "Lemony salads", avoid: "Cilantro" };

test("R8-15 goals: the first one, then how many more; never cut off, nothing to scroll", async ({ page }) => {
  await week(page, ALL);
  const goals = page.getByRole("button", { name: /^Goals/ });
  await expect(goals.locator("[data-goal-tag]")).toHaveCount(1);
  await expect(goals.locator("[data-goal-tag]")).toHaveText("Lose fat");
  await expect(goals).toContainText("+4 more");
  expect(await goals.evaluate((e) => [...e.querySelectorAll("*")].some((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0 && getComputedStyle(x).overflowX !== "visible"))).toBe(false);
});

test("R8-16 About me is roomy like the reference: label above value, 72px a field, 20px at the sides, full-width choices 12px apart", async ({ page }) => {
  await week(page, ALL);
  const about = page.locator("[data-about]");
  const a = await box(about);
  const names = ["Goals", "Activity", "Weight", "Food I like", "Food I avoid", "Recipes I don’t like"];
  const labels = await Promise.all(names.map((n) => box(about.getByText(n, { exact: true }).first())));
  for (let i = 1; i < labels.length; i++) expect(labels[i].y - labels[i - 1].y, `${names[i - 1]} to ${names[i]}`).toBeGreaterThanOrEqual(72);
  for (const l of labels) expect(l.x - a.x).toBeGreaterThanOrEqual(20);
  const weight = await box(page.getByRole("spinbutton", { name: "Weight" }));
  expect(weight.y, "the value is under its label").toBeGreaterThanOrEqual(labels[2].y + labels[2].height - 1);
  expect(Math.abs((await box(page.getByRole("button", { name: /^Goals/ }).locator("[data-goal-tag]"))).x - labels[0].x), "and starts at the same edge").toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: /^Goals/ }).click();
  await page.waitForTimeout(400);
  const tiles = await Promise.all((await page.getByRole("group", { name: "Goals" }).getByRole("button").all()).map(box));
  expect(tiles).toHaveLength(4);
  for (const t of tiles) { expect(t.height).toBeGreaterThanOrEqual(52); expect(t.width).toBeGreaterThanOrEqual(a.width - 56); }
  for (let i = 1; i < 4; i++) expect(tiles[i].y - tiles[i - 1].y - tiles[i - 1].height).toBeGreaterThanOrEqual(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("R8-17 closed points down, open points up", async ({ page }) => {
  await week(page, ALL);
  const turn = (l: Locator) => l.locator("svg").last().evaluate((e) => getComputedStyle(e).rotate + getComputedStyle(e).transform);
  const goals = page.getByRole("button", { name: /^Goals/ });
  expect(await turn(goals)).not.toMatch(/180|-1, 0/);
  await goals.click();
  await page.waitForTimeout(400);
  expect(await turn(goals)).toMatch(/180|-1/);
});

test("R8-18 'more like a recipe card': recipes she doesn't like are cards in the meal's colour, in dark text", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 1 where plan_key = 'mon-lunch'");
  await week(page);
  await page.getByRole("button", { name: /^Recipes I don.t like/ }).click();
  await page.waitForTimeout(400);
  const card = page.locator("[data-disliked] li").first();
  await expect(card).toContainText("Chicken, farro and cucumber salad");
  await expect(card).toContainText("Lunch");
  await expect(card.getByRole("img", { name: "1 out of 5 stars" })).toBeVisible();
  const look = await card.evaluate((e) => { const s = getComputedStyle(e.firstElementChild!.closest("li")!.querySelector("[data-card]")!); return { bg: s.backgroundColor, r: parseFloat(s.borderTopLeftRadius), h: e.getBoundingClientRect().height }; });
  expect(look.bg).toBe("rgb(239, 235, 192)"); // the lunch cards' colour
  expect(look.r).toBeGreaterThanOrEqual(16);
  expect(look.h).toBeGreaterThanOrEqual(72);
  expect(await card.getByText("Chicken, farro and cucumber salad").evaluate((e) => getComputedStyle(e).fontWeight)).toBe("600");
});

test("R8-19 'Additional notes can be double the height as well'", async ({ page }) => {
  await week(page);
  const h = async (n: string) => (await box(page.getByRole("textbox", { name: n }))).height;
  expect(await h("Additional notes")).toBeGreaterThanOrEqual(110);
  expect(Math.abs((await h("Additional notes")) - (await h("How last week went")))).toBeLessThanOrEqual(1);
});
