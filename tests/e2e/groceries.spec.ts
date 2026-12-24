import { expect, test, type Page } from "@playwright/test";
import { DS, reseed, watchErrors } from "./helpers";

// The seed imports a week with a 5-item grocery list shown as "Dec 14–20".
test.beforeEach(() => reseed());

async function openWeekList(page: Page) {
  await page.goto(`/groceries?${DS}`);
  await page.getByRole("button", { name: /Dec 14/ }).click();
  await expect(page.getByRole("checkbox").first()).toBeVisible();
}

// Round 6 ("just have an empty bullet there"): the add field is found by its name, not the old "Add an item" placeholder.
test("E1: adding by tapping away doesn't pull focus (and the keyboard) back to the add field", async ({ page }) => {
  const errors = watchErrors(page);
  await openWeekList(page);
  const add = page.getByLabel("Add to list");
  await add.fill("2 lemons");
  await page.getByRole("checkbox").first().click();
  await expect(page.getByRole("checkbox", { name: /lemon/i })).toBeVisible();
  await page.waitForTimeout(1500);
  const focusedIsAdd = await add.evaluate((el) => el === document.activeElement);
  expect(focusedIsAdd).toBe(false);
  expect(errors).toEqual([]);
});

test("E1: pressing return still keeps the add field ready for the next item", async ({ page }) => {
  await openWeekList(page);
  const add = page.getByLabel("Add to list");
  await add.fill("2 lemons");
  await add.press("Enter");
  await expect(page.getByRole("checkbox", { name: /lemon/i })).toBeVisible();
  await expect(add).toBeFocused();
});

test("E2: clearing the list name puts the old name back instead of showing a blank title", async ({ page }) => {
  await openWeekList(page);
  const name = page.getByLabel("List name");
  const before = await name.inputValue();
  expect(before).not.toBe("");
  await name.fill("");
  await name.blur();
  await expect(name).toHaveValue(before);
});

test("E2: clearing an item's inline name puts the old name back", async ({ page }) => {
  await openWeekList(page);
  const item = page.getByRole("textbox", { name: "Item" }).first();
  const before = await item.inputValue();
  await item.fill("");
  await item.blur();
  await expect(item).toHaveValue(before);
});

test("S1: the dev seed route saves a recipe", async ({ request }) => {
  const res = await request.post("/api/seed", {
    data: { title: "Seeded soup", imageUrl: null, sourceUrl: null, sourceName: null, servings: 2, prepMinutes: 5, cookMinutes: 20, tags: [], ingredientLines: ["1 onion", "500 ml stock"], stepLines: ["Simmer 20 min."], nutrition: null },
  });
  expect(res.status()).toBe(200);
  const { id } = await res.json();
  expect(Number.isInteger(id)).toBe(true);
});
