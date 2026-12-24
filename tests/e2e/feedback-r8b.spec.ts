/**
 * Feedback round 8b (2026-12-23): what the separate grader found in round 8's always-editable sheet and the lists.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const id = () => sql("select id from recipes where title like 'Lemon herb%'");
const method = () => sql(`select replace(method, chr(10), '|') from recipes where id = ${id()}`);

async function steps(page: Page) {
  sql(`update recipes set meal_periods = '{}' where id <> ${id()}`);
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  await picked.waitFor();
  if (!(await picked.getAttribute("aria-label"))?.includes("Lemon")) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await picked.click();
  const d = page.getByRole("dialog");
  await d.getByRole("tab", { name: "Steps" }).click();
  await expect(d.getByRole("textbox", { name: "Step", exact: true })).toHaveCount(4);
  await page.waitForTimeout(600);
  return d;
}

test("R8b-1 clear one step, tap the next and type: the words go into the step that was tapped", async ({ page }) => {
  const d = await steps(page);
  const before = method().split("|");
  const step = d.getByRole("textbox", { name: "Step", exact: true });
  await step.nth(1).fill("");
  await step.nth(2).click();
  await expect(step).toHaveCount(3);
  await page.keyboard.press("End");
  await page.keyboard.type(" Baste once.");
  await page.keyboard.press("Enter");
  await expect.poll(method).toContain("Baste once.");
  const after = method().split("|");
  expect(after).toHaveLength(3);
  expect(after[0]).toBe(before[0]);
  expect(after[1], "the tapped step").toContain("Baste once.");
  expect(after[1].slice(0, 8)).toBe(before[2].slice(0, 8));
  expect(after[2], "the step after it is untouched").toBe(before[3]);
});

test("R8b-2 Undo puts a removed step back and keeps what was rewritten since", async ({ page }) => {
  const d = await steps(page);
  const before = method().split("|");
  const step = d.getByRole("textbox", { name: "Step", exact: true });
  await step.nth(1).fill("");
  await step.nth(1).blur();
  await expect(step).toHaveCount(3);
  await step.nth(0).fill("Heat the oven to 230C.");
  await step.nth(0).blur();
  await expect.poll(method).toMatch(/^Heat the oven to 230C\./);
  await d.getByRole("button", { name: "Undo" }).click();
  await expect.poll(method).toBe(["Heat the oven to 230C.", ...before.slice(1)].join("|"));
  await expect(step).toHaveCount(4);
  await expect(step.nth(0)).toHaveValue("Heat the oven to 230C.");
});

test("R8b-3 a recipe renamed from the log keeps its new name in the log, the plan and the reopened sheet", async ({ page }) => {
  sql("update plan_meals set status = 'skipped', acted_at = now() where plan_key = 'tue-lunch'");
  const old = sql("select title from plan_meals where plan_key = 'tue-lunch'");
  const recipe = sql("select recipe_id from plan_meals where plan_key = 'tue-lunch'");
  expect(sql(`select title from recipes where id = ${recipe}`)).toBe(old);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const log = page.getByRole("region", { name: "Earlier this week" });
  await log.getByRole("button", { name: new RegExp(old) }).click();
  await log.getByRole("button", { name: "Open recipe" }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("textbox", { name: "Ingredient" }).first()).toBeVisible();
  await d.getByRole("textbox", { name: "Recipe name" }).fill("Renamed lunch");
  await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toHaveCount(0);
  await expect.poll(() => sql(`select title from recipes where id = ${recipe}`)).toBe("Renamed lunch");
  await expect(log.getByText("Renamed lunch")).toBeVisible();
  await expect(log.getByText(old)).toHaveCount(0);
  await log.getByRole("button", { name: "Open recipe" }).click();
  await expect(d.getByRole("textbox", { name: "Recipe name" })).toHaveValue("Renamed lunch");
});

test("R8b-4 the sheet names the recipe, not the meal, when the two differ; other meals keep their own names", async ({ page }) => {
  sql("update plan_meals set status = 'skipped', acted_at = now(), title = 'Leftover lunch' where plan_key = 'tue-lunch'");
  const recipe = sql("select recipe_id from plan_meals where plan_key = 'tue-lunch'");
  const real = sql(`select title from recipes where id = ${recipe}`);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const log = page.getByRole("region", { name: "Earlier this week" });
  await log.getByRole("button", { name: /Leftover lunch/ }).click();
  await log.getByRole("button", { name: "Open recipe" }).click();
  const name = page.getByRole("dialog").getByRole("textbox", { name: "Recipe name" });
  await expect(name).toHaveValue(real);
  await name.fill("New name");
  await name.blur();
  await expect.poll(() => sql(`select title from recipes where id = ${recipe}`)).toBe("New name");
  expect(sql("select title from plan_meals where plan_key = 'tue-lunch'")).toBe("Leftover lunch");
});

const reply = (groceries: unknown[]) => ({ format: "recipe-box/week@1", week_of: "2026-12-21", targets: { calories: 1900, protein_g: 140, fat_g: 60, fiber_g: 30 },
  meals: [{ id: "mon-dinner", date: "2026-12-21", period: "dinner", title: "Lentil stew", servings: 1, minutes: 25, ingredients: ["150 g red lentils"], steps: ["Simmer."], macros: { calories: 500, protein_g: 30, carbs_g: 60, fat_g: 9, fiber_g: 15 }, alternates: [] }], groceries });
async function importReply(page: Page, groceries: unknown[]) {
  await page.goto(`/plan/import?${DS}`);
  await page.getByRole("button", { name: /Paste Claude's reply/ }).click();
  await page.getByRole("textbox", { name: "Claude's reply" }).fill("```json\n" + JSON.stringify(reply(groceries)) + "\n```");
  await page.getByRole("button", { name: /^Import/ }).last().click();
  await expect.poll(() => sql("select count(*) from plan_weeks")).toBe("2");
}
const week = async (page: Page) => {
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("heading", { name: "My items" })).toBeVisible();
};

test("R8b-5 a week that came without groceries: the last list stays open with 'My items', and Clear still leaves hers", async ({ page }) => {
  await pinClock(page);
  await week(page);
  await page.getByLabel("Add to list").fill("Paper towels");
  await page.getByLabel("Add to list").press("Enter");
  await expect(page.getByRole("checkbox", { name: "Paper towels" })).toBeVisible();
  await expect.poll(() => sql("select count(*) from grocery_items where name = 'Paper towels'")).toBe("1");
  await importReply(page, []);
  await week(page);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect.poll(() => sql("select string_agg(name, ';') from grocery_items")).toBe("Paper towels");
});

test("R8b-6 a grocery from Claude with an empty aisle is still Claude's, not hers", async ({ page }) => {
  await pinClock(page);
  await importReply(page, [{ aisle: "", item: "red lentils", amount: "150 g" }]);
  expect(sql("select detail from grocery_items where name like 'red lentils%'")).toBe("Other");
});
