/** Feedback round 9 (2026-12-23): About me, the history of recipes made, editing last week's meals, and the page's name. */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { DS, pickFromPill, pinClock, reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());

async function week(page: Page, saved?: unknown) {
  await pinClock(page);
  await page.addInitScript((v) => { if (v && !localStorage.getItem("recipe-box:week-checkin@1")) localStorage.setItem("recipe-box:week-checkin@1", v); }, saved ? JSON.stringify(saved) : "");
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("button", { name: "Copy for Claude" })).toBeEnabled();
}
const about = async (page: Page) => { await page.getByRole("button", { name: "About me", exact: true }).click(); await page.waitForTimeout(450); };
const box = async (l: Locator) => (await l.boundingBox())!;
const note = (page: Page) => page.getByRole("dialog").getByRole("textbox", { name: "Note" });

test("R9-w1 the button on Plan and the page it opens have the same name", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await page.getByRole("link", { name: "Plan next week" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible();
});

test("R9-w2 the arrow is level with the label; two goals fit without '+1 more'; activity is explained only while choosing", async ({ page }) => {
  await week(page, { goals: ["Lose fat", "Build muscle"], activity: "Light" });
  await about(page);
  for (const label of ["Goals", "Activity"]) {
    const row = page.getByRole("button", { name: new RegExp(`^${label}`) });
    const [t, a] = [await box(row.getByText(label, { exact: true })), await box(row.locator("svg").first())];
    expect(Math.abs(t.y + t.height / 2 - a.y - a.height / 2), label).toBeLessThanOrEqual(1);
  }
  const goals = page.getByRole("button", { name: /^Goals/ });
  await expect(goals.locator("[data-goal-tag]")).toHaveText(["Lose fat", "Build muscle"]);
  await expect(goals.getByText(/more$/).locator("visible=true")).toHaveCount(0);
  const activity = page.getByRole("button", { name: /^Activity/ });
  await expect(activity.locator("[data-goal-tag]")).toHaveText("Light");
  await expect(activity).not.toContainText("days a week");
  await activity.click();
  await expect(page.getByRole("radio", { name: "Light", exact: true })).toContainText("exercise 1 to 3 days a week");
});

test("R9-w3 tapping a last-week meal opens it; rating, note and photo are saved and shown; a swipe doesn't open it", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 2, note = 'Too dry' where plan_key = 'tue-dinner'");
  await page.route("**/api/photos", (r) => r.fulfill({ json: { photos: [{ url: "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=" }] } }));
  await week(page);
  const card = page.getByRole("article", { name: "Dinner: Chicken and broccoli" });
  const b = await box(card);
  await page.mouse.move(b.x + 250, b.y + 30);
  await page.mouse.down();
  await page.mouse.move(b.x + 120, b.y + 30, { steps: 8 });
  await page.mouse.up();
  await expect(card.getByRole("button", { name: "Remove" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.mouse.click(b.x + 60, b.y + 30); // closes the swipe
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.mouse.click(b.x + 60, b.y + 30);
  await expect(note(page)).toHaveValue("Too dry");
  await page.getByRole("dialog").locator("input[type=file]").setInputFiles({ name: "a.gif", mimeType: "image/gif", buffer: Buffer.from("R0lGODlhAQABAAAAACwAAAAAAQABAAA=", "base64") });
  await expect(page.getByRole("button", { name: "Change photo" }).last()).toBeVisible();
  await page.getByRole("radio", { name: "5 stars" }).click();
  await note(page).fill("Better with feta");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card.getByRole("img", { name: "5 out of 5 stars" })).toBeVisible();
  await expect(card).toContainText("Better with feta");
  await expect(card.locator("img")).toHaveCount(1);
  expect(sql("select rating || note from plan_meals where plan_key = 'tue-dinner'")).toBe("5Better with feta");
});

test("R9-w4 Recipes I've made: one card per dish, from any week, sorted into liked and didn't like as ratings change", async ({ page }) => {
  sql("update plan_meals set status = 'done' where period = 'snack' and plan_key in ('mon-snack', 'tue-snack')");
  sql("update plan_meals set status = 'done', rating = 1 where plan_key = 'mon-lunch'");
  sql("update plan_meals set status = 'done', rating = 5 where plan_key = 'mon-dinner'");
  sql("insert into plan_weeks (week_of, targets, raw) values ('2026-12-21', '{}', '')"); // all of it is an earlier week now
  await week(page);
  await about(page);
  await page.getByRole("button", { name: /^Recipes I.ve made/ }).click();
  const list = page.locator("[data-history] li");
  await expect(list).toHaveCount(3);
  await expect(list.filter({ hasText: "Cottage cheese and pear" })).toContainText("2 times");
  await page.getByRole("button", { name: "Didn’t like" }).click();
  await expect(list).toHaveCount(1);
  await list.first().getByRole("button").click();
  await page.getByRole("radio", { name: "4 stars" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(list).toHaveCount(0);
  await page.getByRole("button", { name: "Liked", exact: true }).click();
  await expect(list).toHaveCount(2);
  expect(sql("select rating from plan_meals where plan_key = 'mon-lunch'")).toBe("4");
});

test("R9-w5 the profile photo opens in a sheet to move and zoom, and can be adjusted again later", async ({ page }) => {
  await week(page);
  const photo = page.getByRole("button", { name: "Change photo" });
  const chooser = page.waitForEvent("filechooser");
  await photo.click();
  // Red on the left half, blue on the right.
  await (await chooser).setFiles({ name: "me.svg", mimeType: "image/svg+xml", buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="400" height="400" fill="#f00"/><rect x="400" width="400" height="400" fill="#00f"/></svg>`) });
  const sheet = page.getByRole("dialog", { name: "Edit photo" });
  await expect(sheet).toBeVisible();
  const b = await box(page.locator("[data-photo-stage]"));
  await page.mouse.move(b.x + 40, b.y + 90);
  await page.mouse.down();
  await page.mouse.move(b.x + 280, b.y + 90, { steps: 8 }); // drags the red side into the circle
  await page.mouse.up();
  await sheet.getByRole("slider", { name: "Zoom" }).fill("1.5");
  await sheet.getByRole("button", { name: "Save photo" }).click();
  await expect(sheet).toHaveCount(0);
  const middle = await photo.locator("img").evaluate((i: HTMLImageElement) => { const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d")!; x.drawImage(i, 128, 128, 1, 1, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; });
  expect(middle[0]).toBeGreaterThan(200);
  expect(middle[2]).toBeLessThan(60);
  await page.reload();
  await expect(photo.locator("img")).toBeVisible();
  await photo.click();
  await expect(sheet.getByRole("slider", { name: "Zoom" })).toHaveValue("1.5");
  await sheet.getByRole("button", { name: "Close without saving" }).click();
  await expect(sheet).toHaveCount(0);
});

test("R9-w6 the season menu works from the keyboard and closes on a tap outside", async ({ page }) => {
  await week(page);
  const season = page.getByRole("combobox", { name: "Season" });
  await season.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("option", { name: "Winter" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(season).toHaveText("Spring");
  await season.click();
  await page.getByRole("heading", { name: "Other factors" }).click({ position: { x: 4, y: 4 } }); // clear of the menu, which can open upward
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await pickFromPill(page.getByRole("combobox", { name: "Cycle phase" }), "Luteal");
  await expect(page.getByRole("checkbox", { name: "Include cycle phase" })).toBeChecked();
});

const onWheel = () => sql("select count(*) from list_recipes l join lists on lists.id = l.list_id join plan_meals m on m.recipe_id = l.recipe_id where lists.name = 'Rotation' and m.plan_key = 'tue-dinner'");

test("R9-w7 a dish rated 4 or 5 gets a second page to add it to the wheel; it isn't asked again once it's there", async ({ page }) => {
  sql("update plan_meals set status = 'done' where plan_key = 'tue-dinner'");
  await week(page);
  const edit = page.getByRole("button", { name: "Edit Chicken and broccoli" });
  const sheet = page.getByRole("dialog");
  const rate = async (stars: string) => { await edit.click(); await page.getByRole("radio", { name: stars }).click(); await page.getByRole("button", { name: "Done" }).click(); };
  await rate("2 stars");
  await expect(sheet).toHaveCount(0);
  expect(onWheel()).toBe("0");
  await rate("5 stars");
  await expect(sheet.getByRole("heading", { name: "Add it to your wheel?" })).toBeFocused();
  await sheet.getByRole("button", { name: "Add to wheel" }).click();
  await expect(sheet.getByRole("heading", { name: "It’s on your wheel" })).toBeVisible();
  await expect(sheet).toHaveCount(0);
  expect(onWheel()).toBe("1");
  await rate("4 stars");
  await expect(sheet).toHaveCount(0);
});
