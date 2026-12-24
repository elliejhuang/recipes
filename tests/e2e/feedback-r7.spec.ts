/**
 * Feedback round 7 (2026-12-23). Contract:
 *  Swap sheet: heading "Swap lunch", then one plain list of options; no "Instead of", no group headings; an uploaded photo shows.
 *  Recipe sheet: a choice is one row; opened, group "Choose one" lists the options (round 8).
 *  About me: folded Goals shows the first tag and "+N more" (round 8); [data-none] "Not selected" on Activity;
 *   button /^Recipes I don't like/ opens a list filled from ratings of 1 or 2.
 *  Season and cycle: a filled dot, no check mark. "How last week went" and "Leftover ingredients": twice as tall.
 *  Groceries: a swap leaves the list alone (round 8).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const box = async (l: Locator) => (await l.boundingBox())!;
const RED = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2240%22 height=%2230%22/%3E";
const list = () => sql("select string_agg(name || '|' || coalesce(detail,'-') || '|' || checked, ';' order by position, id) from grocery_items");

const friLunch = (page: Page) => page.locator("article", { hasText: "Friday farro salad" });

async function openSwap(page: Page, card: Locator) {
  await card.scrollIntoViewIfNeeded();
  const b = await box(card);
  const y = b.y + Math.min(40, b.height / 2);
  await page.mouse.move(b.x + b.width - 40, y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + b.width - 40 - 19 * i, y);
  await page.waitForTimeout(120);
  await page.mouse.up();
  await card.getByRole("button", { name: /^Swap/ }).click();
  const d = page.getByRole("dialog");
  await expect(d).toBeVisible();
  await page.waitForTimeout(350);
  return d;
}
async function plan(page: Page) {
  sql("update plan_meals set title = 'Friday farro salad' where plan_key = 'fri-lunch'");
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}

test("R7-1 swap: no 'Instead of', no groups, just the options, with a photo when there is one", async ({ page }) => {
  sql(`insert into photos (recipe_id, storage_path, url, is_cover) select recipe_id, 'x', '${RED}', true from plan_meals where title = 'Tuna white bean tartine' and alternate_of = (select id from plan_meals where plan_key = 'fri-lunch')`);
  await plan(page);
  const d = await openSwap(page, friLunch(page));
  await expect(d.getByText(/Instead of/)).toHaveCount(0);
  await expect(d.getByText(/This week|alternates|rotation/i)).toHaveCount(0);
  await expect(d.getByRole("heading")).toHaveCount(1);
  await expect(d.getByRole("list")).toHaveCount(1);
  const tuna = d.getByRole("button", { name: /Tuna white bean tartine/ });
  await expect(tuna.locator("img")).toHaveCount(1);
  const img = await box(tuna.locator("img"));
  expect(img.width).toBeGreaterThanOrEqual(40);
  await expect(d.getByRole("button", { name: /Lentil soup/ }).locator("img")).toHaveCount(0);
  await expect(d.getByRole("button", { name: /Leftover chicken/ })).toContainText("Today"); // which day a trade is with still shows
});

test("R7-2 a meal just swapped in has its ingredients and steps straight away", async ({ page }) => {
  await plan(page);
  const d = await openSwap(page, friLunch(page));
  await page.route("**/*", async (r) => { if (r.request().method() === "POST") await new Promise((ok) => setTimeout(ok, 6000)); await r.continue().catch(() => {}); });
  await d.getByRole("button", { name: /Tuna white bean tartine/ }).click();
  const card = page.locator("article", { hasText: "Tuna white bean tartine" });
  await card.locator("[data-meal-toggle]").click();
  await expect(card.getByText(/white beans/).first()).toBeVisible({ timeout: 3000 });
  await card.getByRole("tab", { name: "Steps" }).click();
  await expect(card.getByText(/Mash beans with tuna/)).toBeVisible({ timeout: 1500 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("R7-3 a swap leaves the grocery list alone, and so does Undo", async ({ page }) => {
  const before = list();
  await plan(page);
  const d = await openSwap(page, friLunch(page));
  await d.getByRole("button", { name: /Tuna white bean tartine/ }).click();
  await expect.poll(() => sql("select status from plan_meals where title = 'Friday farro salad'")).toBe("swapped");
  expect(list()).toBe(before);
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => sql("select status from plan_meals where title = 'Friday farro salad'")).toBe("queued");
  expect(list()).toBe(before);
});

test("R7-4 trading days or swapping changes nothing on the list, and a ticked item stays ticked and whole", async ({ page }) => {
  sql("update grocery_items set checked = true where name like 'farro%'");
  await plan(page);
  const before = list();
  let d = await openSwap(page, friLunch(page));
  await d.getByRole("button", { name: /Leftover chicken/ }).click();
  await expect.poll(() => sql("select date from plan_meals where plan_key = 'fri-lunch'")).toBe("2026-12-16");
  expect(list()).toBe(before);
  await page.reload();
  d = await openSwap(page, friLunch(page));
  await d.getByRole("button", { name: /Lentil soup/ }).click();
  await expect.poll(() => sql("select status from plan_meals where title = 'Friday farro salad'")).toBe("swapped");
  expect(list()).toBe(before);
});

const DISH = "Lemon herb roast chicken";
test("R7-5 ingredient choices open as plain lines under their row, the chosen one marked (round 8)", async ({ page }) => {
  sql(`update ingredients set raw = '600 g chicken thighs', name = 'chicken thighs', slot = 'bird', selected = false where id = (select min(id) from ingredients where recipe_id = (select id from recipes where title = '${DISH}'))`);
  for (const [n, on] of [["turkey breast fillets", false], ["extra firm smoked tofu", false], ["butternut squash", true]] as const)
    sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) select recipe_id, '600 g ${n}', '${n}', 'bird', ${on}, position from ingredients where raw = '600 g chicken thighs'`);
  sql(`update recipes set meal_periods = '{}' where title <> '${DISH}'`);
  sql(`update recipes set meal_periods = '{main}' where title = '${DISH}'`);
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  const picked = page.locator('[role="option"][aria-selected="true"]');
  await picked.waitFor();
  if (!(await picked.getAttribute("aria-label"))?.includes(DISH)) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await picked.click();
  const d = page.getByRole("dialog");
  const row = d.getByRole("button", { name: /butternut squash/, expanded: false });
  await row.click();
  const g = d.getByRole("group", { name: "Choose one" });
  await expect(g.getByRole("button")).toHaveCount(4);
  await page.waitForTimeout(500);
  const boxes = await Promise.all((await g.getByRole("button").all()).map(box));
  for (let i = 1; i < 4; i++) expect(boxes[i].y, "one under another").toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 0.5);
  const sheetBox = await box(d);
  for (const b of boxes) expect(b.x + b.width).toBeLessThanOrEqual(sheetBox.x + sheetBox.width);
  await expect(g.getByRole("button", { pressed: true })).toHaveText(/butternut squash/);
  await g.getByRole("button", { name: /chicken thighs/ }).click();
  await expect.poll(() => sql("select raw from ingredients where slot = 'bird' and selected")).toBe("600 g chicken thighs");
});

async function week(page: Page, saved?: unknown) {
  await pinClock(page);
  await page.addInitScript((v) => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void ((window as any).__copied = String(t)) } });
    if (v && !localStorage.getItem("recipe-box:week-checkin@1")) localStorage.setItem("recipe-box:week-checkin@1", v);
  }, saved ? JSON.stringify(saved) : "");
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible();
}
const about = async (page: Page) => { await page.getByRole("button", { name: "About me", exact: true }).click(); await page.waitForTimeout(450); };

test("R7-6 goals folded: as many as fit and how many more, on one line, nothing to scroll (round 9)", async ({ page }) => {
  await week(page, { goals: ["Lose fat", "Build muscle", "More energy", "Maintain"], otherGoal: "Half marathon" });
  await about(page);
  const tags = page.locator("[data-goal-tag]");
  await expect(tags).toHaveText(["Lose fat", "Build muscle"]);
  await expect(page.getByRole("button", { name: /^Goals/ })).toContainText("+3 more");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("R7-7 Activity says 'Not selected' until something is, and can go back to it", async ({ page }) => {
  await week(page);
  await about(page);
  const row = page.getByRole("button", { name: /^Activity/ });
  await expect(row.locator("[data-none]")).toHaveText("Not selected");
  expect(await row.locator("[data-none]").evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius))).toBeGreaterThan(10);
  await row.click();
  const active = page.getByRole("radio", { name: "Active", exact: true });
  await active.click();
  await row.click();
  await expect(row.locator("[data-none]")).toHaveCount(0);
  await expect(row).toContainText("Active");
  await row.click();
  await active.click();
  await row.click();
  await expect(row.locator("[data-none]")).toBeVisible();
});

test("R7-8 'Didn't like' in Recipes I've made fills itself from low ratings, and Claude gets the history", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 1 where plan_key = 'mon-lunch'");
  sql("update plan_meals set status = 'done', rating = 5 where plan_key = 'mon-dinner'");
  await week(page);
  await about(page);
  const row = page.getByRole("button", { name: /^Recipes I.ve made/ });
  await row.click();
  await page.getByRole("button", { name: "Didn’t like" }).click();
  const panel = page.locator("[data-history]");
  await expect(panel).toContainText("Chicken, farro and cucumber salad");
  await expect(panel).not.toContainText("Black bean");
  const copy = page.getByRole("button", { name: "Copy for Claude" });
  await expect(copy).toBeEnabled();
  await copy.click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied ?? "")).toContain("Recipes I don't like: Chicken, farro and cucumber salad (1/5)");
});

test("R7-9 the two boxes are twice as tall", async ({ page }) => {
  await week(page);
  for (const n of ["How last week went", "Leftover ingredients"]) expect((await box(page.getByRole("textbox", { name: n }))).height, n).toBeGreaterThanOrEqual(110);
});

test("R7-10 season and cycle: a filled dot, no check mark", async ({ page }) => {
  await week(page);
  const s = page.getByRole("checkbox", { name: "Include season" });
  await expect(s).toBeChecked();
  await expect(s.locator("svg")).toHaveCount(0);
  const fill = () => s.evaluate((e) => [...e.querySelectorAll("*")].some((x) => getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)"));
  expect(await fill()).toBe(true);
  await s.click();
  await expect(s).not.toBeChecked();
  await page.waitForTimeout(250);
  expect(await fill()).toBe(false);
});

test("R7-11 pasting Claude's reply fills the grocery list; a reply without one says so before importing", async ({ page }) => {
  const reply = (groceries: unknown[]) => "```json\n" + JSON.stringify({ format: "recipe-box/week@1", week_of: "2026-12-21", targets: {}, groceries,
    meals: [{ id: "mon-dinner", date: "2026-12-21", period: "dinner", title: "Lentil stew", servings: 1, minutes: 25, ingredients: ["150 g red lentils"], steps: ["Simmer."], macros: { calories: 600, protein_g: 40, fat_g: 15, fiber_g: 12 } }] }) + "\n```";
  await week(page);
  await page.getByRole("button", { name: "Paste Claude's reply" }).click();
  const field = page.getByRole("textbox", { name: "Claude's reply" });
  await field.fill(reply([]));
  await expect(page.getByText(/no grocery list/i)).toBeVisible();
  await field.fill(reply([{ aisle: "Pantry", item: "red lentils", amount: "150 g" }]));
  await expect(page.getByText(/no grocery list/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Add to plan" }).click();
  await expect.poll(list, { timeout: 15_000 }).toBe("red lentils, 150 g|Pantry|false");
});
