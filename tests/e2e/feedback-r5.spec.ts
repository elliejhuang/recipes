/**
 * Feedback round 5 (2026-12-22): Ellie's notes after cooking with the live app. One test per line that asks for a
 * change, quoted. Full text: design-loop/feedback-r5/feedback-verbatim.txt.
 *
 * Not tested here: the Attach photos control (its look waits for her pick) and whether speech is audible on a real
 * iPhone (no browser test can hear it).
 *
 * Round 6 changed names this file uses: see the notes on the tests below.
 * CONTRACT
 *  Plan card (article): swipe actions are real buttons with data-swipe-action="swap" | "skip" | "done". They stay after
 *   release; a full swipe fires the outer one. Open card: tablist "Meal details" with tabs "Ingredients" and "Steps",
 *   one tabpanel. Skipped meals: region "Skipped meals", one listitem each, buttons "Make <title> today" / "... tomorrow".
 *  Swap sheet: h3 "This week" lists the other meals of the same period; picking one trades the two days.
 *  Your week (/plan/import): button "Profile" (aria-expanded) at the top. h2 order: Last week, How last week went,
 *   What do you have left over that you want to use next week?, Other factors, Media, Additional notes.
 *   Other factors: switches "Include season", "Include cycle phase"; selects "Season", "Cycle phase".
 *   Profile, open: button "Change photo", goals, activity, weight, textboxes "Food preferences" and "Foods to avoid".
 *  Recipe sheet: [data-recipe-photo] is the round photo; tags are lowercase; nothing in it edits except Edit.
 *  Voice: Steps page is a list; the current step has aria-current="step".
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

const RED = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='30'%3E%3Crect width='40' height='30' fill='%23c33'/%3E%3C/svg%3E";
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}

async function drag(page: Page, el: Locator, dx: number, release = true) {
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  const y = box.y + 50;
  const x0 = dx < 0 ? box.x + box.width - 30 : box.x + 30;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 + (dx * i) / 12, y);
    await page.waitForTimeout(16);
  }
  if (release) await page.mouse.up();
  await page.waitForTimeout(450);
}

const act = (card: Locator, k: "swap" | "skip" | "done") => card.locator(`[data-swipe-action="${k}"]`);

/** Round 9: a full swipe opens Swap, so skipping is swipe, then tap. */
async function skip(page: Page, card: Locator) {
  await drag(page, card, -190);
  await act(card, "skip").click();
}

/** Give every queued lunch its own name, so trades and skips can be told apart. */
const nameLunches = () => sql("update plan_meals set title = 'Lunch of ' || split_part(plan_key, '-', 1) where period = 'lunch' and status = 'queued'");
const lunch = (page: Page, d: string) => page.locator(`article[aria-label="Lunch: Lunch of ${d}"]`);
const dateOf = (d: string) => sql(`select date from plan_meals where title = 'Lunch of ${d}' and status = 'queued'`);

/* ------------------------------------------------------------------ Plan --- */

test("R5-1 'You should still be able to see like the swap and the skip': both stay after release, as tall and as round as the card", async ({ page }) => {
  await plan(page);
  const card = page.locator('article[aria-label^="Lunch:"]').first();
  await drag(page, card, -190);
  await expect(act(card, "swap")).toBeVisible();
  await expect(act(card, "skip")).toBeVisible();
  const box = (await card.boundingBox())!;
  const cardRadius = await card.evaluate((el) => Math.max(...[el, ...el.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().height >= el.getBoundingClientRect().height - 1).map((n) => parseFloat(getComputedStyle(n).borderTopLeftRadius) || 0)));
  const at: number[] = [];
  for (const k of ["skip", "swap"] as const) {
    const b = (await act(card, k).boundingBox())!;
    expect(Math.abs(b.height - box.height), `${k} is full height`).toBeLessThanOrEqual(1);
    expect(Math.abs(b.y - box.y)).toBeLessThanOrEqual(1);
    expect(await act(card, k).evaluate((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius)), `${k} radius`).toBe(cardRadius);
    expect(await act(card, k).evaluate((e) => parseFloat(getComputedStyle(e).opacity))).toBeGreaterThan(0.98);
    at.push(b.x, b.x + b.width);
  }
  expect(at[2] - at[1], "round 9: Skip is left of Swap, with a gap").toBeGreaterThanOrEqual(4);
  // Still open a moment later: nothing fires until one is tapped.
  await page.waitForTimeout(800);
  await expect(act(card, "skip")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("R5-2 the two actions do what they say when tapped, and tapping the card puts it back", async ({ page }) => {
  nameLunches();
  await plan(page);
  const card = lunch(page, "wed");
  await drag(page, card, -190);
  await card.locator("[data-meal-title]").click({ force: true, position: { x: 230, y: 10 } });
  await expect(act(card, "skip")).toBeHidden();
  await expect(card.locator("[data-meal-toggle]"), "that tap closes the swipe, it doesn't open the card").toHaveAttribute("aria-expanded", "false");
  await drag(page, card, -190);
  await act(card, "swap").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await drag(page, card, -190);
  await act(card, "skip").click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => sql("select status from plan_meals where title = 'Lunch of wed'")).toBe("skipped");
});

test("R5-3 one card open at a time; a full swipe opens Swap (round 9; it used to skip); swiping right a little shows Made it and waits", async ({ page }) => {
  nameLunches();
  await plan(page);
  const cards = page.locator("article");
  await drag(page, cards.nth(1), -190);
  await drag(page, cards.nth(2), -190);
  await expect(act(cards.nth(1), "skip")).toBeHidden();
  await expect(act(cards.nth(2), "skip")).toBeVisible();
  await drag(page, cards.nth(1), 110);
  await expect(act(cards.nth(1), "done")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await drag(page, lunch(page, "thu"), -310);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(lunch(page, "thu")).toHaveCount(1);
});

test("R5-4 'swap for any lunch in this week's meal plan': the sheet lists this week's lunches and trades the days, and undo trades back", async ({ page }) => {
  nameLunches();
  const [wed, fri] = [dateOf("wed"), dateOf("fri")];
  const count = sql("select count(*) from plan_meals where status = 'queued'");
  await plan(page);
  await drag(page, lunch(page, "wed"), -190);
  await act(lunch(page, "wed"), "swap").click();
  const sheet = page.getByRole("dialog");
  // r7: one plain list, so only the sheet's own heading.
  await expect(sheet.getByRole("heading")).toHaveCount(1);
  for (const d of ["mon", "tue", "thu", "fri", "sat", "sun"]) await expect(sheet.getByRole("button", { name: new RegExp(`Lunch of ${d}`) })).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: /Lunch of wed/ })).toHaveCount(0);
  await sheet.getByRole("button", { name: /Lunch of fri/ }).click();
  await expect.poll(() => dateOf("fri")).toBe(wed);
  expect(dateOf("wed")).toBe(fri);
  expect(sql("select count(*) from plan_meals where status = 'queued'"), "no meal lost or doubled").toBe(count);
  // On screen too: Friday's lunch now comes first.
  const y = async (d: string) => (await lunch(page, d).boundingBox())!.y;
  await expect.poll(async () => (await y("fri")) < (await y("wed"))).toBe(true);
  await page.locator("[data-toast-undo]").click();
  await expect.poll(() => dateOf("fri")).toBe(fri);
  expect(dateOf("wed")).toBe(wed);
  await expect.poll(async () => (await y("wed")) < (await y("fri"))).toBe(true);
});

// Round 8: skipped meals are lines in the "Earlier this week" log; a tapped one offers "Move to today".
const skippedList = (page: Page) => page.getByRole("region", { name: "Earlier this week" });
const skippedRows = (page: Page) => skippedList(page).getByRole("listitem").filter({ has: page.getByRole("img", { name: "Skipped", exact: true }) });
async function moveToToday(page: Page, title: string) {
  const li = skippedRows(page).filter({ hasText: title });
  const row = li.getByRole("button", { name: new RegExp(title) });
  // Right after a load the first tap can land before the page is listening.
  await expect(async () => {
    if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true", { timeout: 500 });
  }).toPass();
  await li.getByRole("button", { name: "Move to today" }).click();
}

test("R5-5 'I want to be able to see my skipped meals somewhere so that I can still make them'", async ({ page }) => {
  nameLunches();
  await plan(page);
  await expect(skippedList(page)).toHaveCount(0);
  await skip(page, lunch(page, "mon"));
  await expect(skippedList(page)).toContainText("Lunch of mon");
  await expect.poll(() => sql("select status from plan_meals where title = 'Lunch of mon'")).toBe("skipped");
  await page.reload();
  await expect(skippedList(page)).toContainText("Lunch of mon");
  // Still in the swap rotation.
  await drag(page, lunch(page, "thu"), -190);
  await act(lunch(page, "thu"), "swap").click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /Lunch of mon/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Bring it back today (the device's day, not its old Monday).
  await moveToToday(page, "Lunch of mon");
  await expect(lunch(page, "mon")).toBeVisible();
  await expect(skippedList(page)).toHaveCount(0);
  await expect.poll(() => sql("select status || ' ' || date from plan_meals where title = 'Lunch of mon'")).toBe("queued 2026-12-16");
  // Undo sends it back to the log as skipped, on its own day.
  await page.locator("[data-toast-undo]").click();
  await expect(skippedList(page)).toContainText("Lunch of mon");
  await expect.poll(() => sql("select status || ' ' || date from plan_meals where title = 'Lunch of mon'")).toBe("skipped 2026-12-14");
});

test("R5-6 a skipped meal moves to today (round 8 dropped Tomorrow); one swapped into another slot leaves the log", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set status = 'skipped', acted_at = now() where title in ('Lunch of mon', 'Lunch of tue')");
  await plan(page);
  await moveToToday(page, "Lunch of mon");
  await expect.poll(() => sql("select status || ' ' || date from plan_meals where title = 'Lunch of mon'")).toBe("queued 2026-12-16");
  await drag(page, lunch(page, "fri"), -190);
  await act(lunch(page, "fri"), "swap").click();
  await page.getByRole("dialog").getByRole("button", { name: /Lunch of tue/ }).click();
  await expect(lunch(page, "tue")).toBeVisible();
  await expect(skippedList(page)).toHaveCount(0);
  // Let the swap land before reloading, or the new page can read the plan from before it.
  await expect.poll(() => sql("select count(*) from plan_meals where title = 'Lunch of tue' and status = 'queued'")).toBe("1");
  await page.reload();
  await expect(lunch(page, "tue")).toBeVisible();
  await expect(skippedRows(page)).toHaveCount(0);
});

test("R5-7 skipped meals still show when nothing else is left to cook", async ({ page }) => {
  nameLunches();
  sql("update plan_meals set status = 'done' where status = 'queued' and title <> 'Lunch of thu'");
  sql("update plan_meals set status = 'skipped' where title = 'Lunch of thu'");
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(skippedList(page)).toContainText("Lunch of thu");
});

test("R5-8 'I want the instructions for how to make something to appear when I click on the tile as well'", async ({ page }) => {
  await plan(page);
  const card = page.locator('article[aria-label^="Lunch: Chicken, farro"]').first();
  await expect(card.getByRole("tab", { name: "Steps" })).toBeHidden();
  await card.locator("[data-meal-toggle]").click();
  const tabs = card.getByRole("tablist", { name: "Meal details" });
  await expect(tabs.getByRole("tab")).toHaveText(["Ingredients", "Steps"]);
  await expect(card.getByRole("tab", { name: "Ingredients" })).toHaveAttribute("aria-selected", "true");
  await expect(card.getByText("cucumber", { exact: false }).first()).toBeVisible();
  await card.getByRole("tab", { name: "Steps" }).click();
  await expect(card.getByRole("tab", { name: "Steps" })).toHaveAttribute("aria-selected", "true");
  const panel = card.getByRole("tabpanel");
  await page.waitForTimeout(450);
  for (const s of ["Cook farro 25 min in salted water.", "Slice cucumber and chicken.", "Toss with oil and lemon."]) {
    const li = panel.getByRole("listitem").filter({ hasText: s });
    await expect(li).toBeVisible();
    // Really shown, not clipped by the card.
    const [l, c] = [(await li.boundingBox())!, (await card.boundingBox())!];
    expect(l.y + l.height).toBeLessThanOrEqual(c.y + c.height);
  }
});

test("R5-9 'The undo should only appear after you do something', and goes away with its message", async ({ page }) => {
  await plan(page);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await skip(page, page.locator('article[aria-label^="Lunch:"]').first());
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 11_000 });
});

/* ------------------------------------------------------------- Your week --- */

const LEFT = "Leftover ingredients"; // round 6: "Ingredients for next week or like leftover ingredients"
const OLD_LEFT = "What do you have left over that you want to use next week?";
// Round 6: How / Leftover / Notes are the boxes' filler text now, and "Media" says "Additional media".
const HEADS = ["Last week", "Other factors", "Additional media"];
const KEY = "recipe-box:week-checkin@1";

async function week(page: Page, saved?: unknown) {
  await pinClock(page);
  await page.addInitScript(
    ([k, v]) => {
      const w = window as any;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void (w.__copied = String(t)) } });
      if (v && !localStorage.getItem(k)) localStorage.setItem(k, v);
    },
    [KEY, saved ? JSON.stringify(saved) : ""] as const,
  );
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Your week" })).toBeVisible();
}
async function copied(page: Page) {
  await page.evaluate(() => void ((window as any).__copied = ""));
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied as string)).not.toBe("");
  return page.evaluate(() => (window as any).__copied as string);
}
/** Round 6: goals and activity each open from their own row. */
async function openRows(page: Page) {
  for (const name of [/^Goals/, /^Activity/]) await page.locator("[data-about]").getByRole("button", { name }).click();
}
const top = async (l: Locator) => (await l.boundingBox())!.y;
const profile = (page: Page) => page.getByRole("button", { name: "About me", exact: true });

test("R5-10 the page order: About me at the very top, then the sections, with no Edit sections", async ({ page }) => {
  // "make this kind of like a profile at the very top" / "I think the edit section is unnecessary" / "Instead of leftovers, say, ..."
  await week(page);
  await expect(profile(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(HEADS);
  const ys = [await top(profile(page))];
  const head = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
  const box = (name: string) => page.getByRole("textbox", { name });
  for (const l of [head("Last week"), box("How last week went"), box(LEFT), head("Other factors"), head("Additional media"), box("Additional notes")]) ys.push(await top(l));
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
  await expect(page.getByRole("button", { name: /edit sections/i })).toHaveCount(0);
  await expect(page.getByText(/include any additional info/i)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: LEFT })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Additional notes" })).toBeVisible();
});

test("R5-11 'It doesn't have to say goals, weight, and activity before you tap in': About me opens to goals, activity, weight and food preferences", async ({ page }) => {
  await week(page);
  expect((await profile(page).innerText()).trim()).toBe("About me");
  await profile(page).click();
  await openRows(page);
  await expect(page.getByRole("group", { name: "Goals" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Activity" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change photo" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "Weight" }).fill("138");
  await page.getByRole("textbox", { name: "Food I like" }).fill("Loves lemony salads");
  await page.getByRole("textbox", { name: "Food I avoid" }).fill("Cilantro");
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(profile(page)).toHaveAttribute("aria-expanded", "false");
  await profile(page).click();
  await expect(page.getByRole("textbox", { name: "Food I like" })).toHaveValue("Loves lemony salads");
  const text = await copied(page);
  for (const v of ["138", "Loves lemony salads", "Cilantro"]) expect(text).toContain(v);
});

test("R5-12 the profile photo is picked on the phone, shown in the header, and kept", async ({ page }) => {
  await week(page);
  await profile(page).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Change photo" }).click();
  // A big photo: it must be shrunk before it's stored.
  const big = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 3000;
    const x = c.getContext("2d")!;
    for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 37} 80% 50%)`; x.fillRect((i * 151) % 3000, (i * 211) % 3000, 260, 260); }
    return c.toDataURL("image/png").split(",")[1];
  });
  await (await chooser).setFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(big, "base64") });
  const img = page.locator("[data-profile-photo] img");
  await expect(img).toBeVisible();
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => Object.values(localStorage).reduce((n, v) => n + v.length, 0)), "stored small").toBeLessThan(200_000);
});

test("R5-13 'Other factors': season and cycle are dropdowns you can turn on and off", async ({ page }) => {
  await week(page);
  const season = page.getByRole("combobox", { name: "Season" });
  const cycle = page.getByRole("combobox", { name: "Cycle phase" });
  const sSwitch = page.getByRole("checkbox", { name: "Include season" });
  const cSwitch = page.getByRole("checkbox", { name: "Include cycle phase" });
  await expect(sSwitch).toBeChecked();
  await expect(season.locator("option:checked")).toHaveText("Winter"); // from the date
  await expect(cSwitch).not.toBeChecked();
  await cSwitch.click();
  await expect(cSwitch).toBeChecked();
  await expect(cycle.locator("option")).toHaveText(["Period", "Follicular", "Ovulation", "Luteal"]);
  await cycle.selectOption({ label: "Luteal" });
  let text = await copied(page);
  expect(text).toMatch(/Season: Winter/);
  expect(text).toMatch(/Cycle phase: Luteal/);
  await sSwitch.click();
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(sSwitch).not.toBeChecked();
  await expect(cSwitch).toBeChecked();
  text = await copied(page);
  expect(text).not.toMatch(/^Season:/m);
  expect(text).toMatch(/Cycle phase: Luteal/);
});

test("R5-14 what is already saved on her phone survives: old section names, a hidden section and a custom section", async ({ page }) => {
  await week(page, {
    sections: [
      { id: "last", name: "Last week", kind: "last", visible: true },
      { id: "how", name: "How last week went", kind: "text", visible: true },
      { id: "leftovers", name: "Leftovers", kind: "text", visible: false },
      { id: "this", name: "This week", kind: "about", visible: true },
      { id: "media", name: "Media", kind: "media", visible: true },
      { id: "c1", name: "Sleep", kind: "text", visible: true },
    ],
    text: { how: "Hungry by 3pm", leftovers: "Half a pot of chili", c1: "Woke up twice" },
    choice: {}, goals: ["Lose fat"], activity: "Active", weight: "138", cycle: "luteal",
  });
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(HEADS);
  await expect(page.getByRole("textbox", { name: "How last week went" })).toHaveValue("Hungry by 3pm");
  await expect(page.getByRole("textbox", { name: LEFT })).toHaveValue("Half a pot of chili");
  await expect(page.getByRole("textbox", { name: "Additional notes" })).toHaveValue(/Woke up twice/);
  await expect(page.getByRole("checkbox", { name: "Include cycle phase" })).toBeChecked();
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Additional notes" })).toHaveValue(/Woke up twice/); // loaded first
  expect((await page.getByRole("textbox", { name: "Additional notes" }).inputValue()).match(/Woke up twice/g), "carried over once").toHaveLength(1);
  const text = await copied(page);
  for (const v of ["Lose fat", "Active", "138", "Luteal", "Hungry by 3pm", "Half a pot of chili", "Woke up twice"]) expect(text).toContain(v);
  expect(text, "a question makes a poor label").not.toContain(OLD_LEFT);
});

test("R5-15 'additional notes at the bottom beyond additional photos' are kept and copied", async ({ page }) => {
  await week(page);
  await page.getByRole("textbox", { name: "Additional notes" }).fill("Friends over on Friday");
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Additional notes" })).toHaveValue("Friends over on Friday");
  expect(await copied(page)).toContain("Friends over on Friday");
});

test("R5-16 'Last week should include a photo if you uploaded a photo, just like a small one on the left side'", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 4 where plan_key in ('mon-dinner', 'tue-dinner')");
  const rid = sql("select recipe_id from plan_meals where plan_key = 'tue-dinner'");
  sandboxQuery(`insert into photos (recipe_id, storage_path, url, is_cover) values (${rid}, 'x', '${RED.replace(/'/g, "''")}', true)`);
  await week(page);
  const withPhoto = page.getByRole("article", { name: "Dinner: Chicken and broccoli" });
  const img = withPhoto.locator("img");
  await expect(img).toBeVisible();
  const [i, c, t] = [(await img.boundingBox())!, (await withPhoto.boundingBox())!, (await withPhoto.getByText("Chicken and broccoli").boundingBox())!];
  expect(i.width).toBeLessThanOrEqual(64);
  expect(i.x - c.x).toBeLessThanOrEqual(24);
  expect(i.x + i.width).toBeLessThanOrEqual(t.x);
  await expect(page.getByRole("article", { name: /Black bean/ }).locator("img")).toHaveCount(0); // none uploaded: no empty box
});

test("R5-17 'The stars look a little bit angular': rounded corners", async ({ page }) => {
  sql("update plan_meals set status = 'done', rating = 4 where plan_key = 'tue-dinner'");
  await week(page);
  const join = await page.getByRole("img", { name: "4 out of 5 stars" }).locator("path").first().evaluate((p) => {
    const s = getComputedStyle(p);
    return { join: s.strokeLinejoin, w: parseFloat(s.strokeWidth), stroke: s.stroke };
  });
  expect(join.join).toBe("round");
  expect(join.w).toBeGreaterThanOrEqual(2);
  expect(join.stroke).not.toBe("none");
});

/* --------------------------------------------------------------- Recipes --- */

async function wheel(page: Page) {
  await pinClock(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.__osc = 0;
    w.__noise = 0;
    const AC = window.AudioContext;
    const o = AC.prototype.createOscillator, b = AC.prototype.createBufferSource;
    AC.prototype.createOscillator = function (this: AudioContext) { w.__osc++; return o.call(this); };
    AC.prototype.createBufferSource = function (this: AudioContext) { w.__noise++; return b.call(this); };
  });
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("option").first()).toBeVisible();
}
const openPick = (page: Page) => page.locator('[role="option"][aria-selected="true"]').click();

test("R5-18 'I don't like the ding': turning and landing only clicks", async ({ page }) => {
  await wheel(page);
  await page.getByRole("button", { name: "Spin" }).click();
  await page.waitForTimeout(1800);
  const s = await page.evaluate(() => ({ osc: (window as any).__osc, noise: (window as any).__noise }));
  expect(s.noise, "still clicks").toBeGreaterThan(0);
  expect(s.osc, "no chime").toBe(0);
});

test("R5-19 breakfast, lunch, dinner and snacks are lowercase in the menu", async ({ page }) => {
  await wheel(page);
  await page.getByRole("heading", { level: 1 }).getByRole("button").click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["breakfast", "lunch", "dinner", "snacks"]);
  expect(await page.getByRole("menuitemradio").first().evaluate((e) => (e as HTMLElement).innerText.trim())).toBe("breakfast");
});

/** The first main-dish recipe gets a wide photo, like most of hers. */
const photoOnPick = () => sandboxQuery(`update recipes set image_url = '${RED.replace(/'/g, "''")}' where 'main' = any(meal_periods)`);

test("R5-20 recipe sheet: a round photo, and a lunch tag and a dinner tag in lowercase", async ({ page }) => {
  // "maybe we should keep it as a circle" / "should be a lunch tag and a dinner tag ... and they should be lowercase"
  photoOnPick();
  await wheel(page);
  await openPick(page);
  const sheet = page.getByRole("dialog");
  const photo = sheet.locator("[data-recipe-photo]");
  await expect(photo).toBeVisible();
  await page.waitForTimeout(700);
  const p = await photo.evaluate((e) => ({ w: e.clientWidth, h: e.clientHeight, r: getComputedStyle(e).borderTopLeftRadius }));
  expect(Math.abs(p.w - p.h)).toBeLessThanOrEqual(1);
  expect(p.r === "50%" || parseFloat(p.r) >= p.w / 2).toBe(true);
  await expect(sheet.getByText("lunch", { exact: true })).toBeVisible();
  await expect(sheet.getByText("dinner", { exact: true })).toBeVisible();
  await expect(sheet.getByText(/Lunch & Dinner/)).toHaveCount(0);
});

test("R5-21 'the edit and the X look off': quiet, no taller than 44px, and they take no extra band above the photo", async ({ page }) => {
  photoOnPick();
  await wheel(page);
  await openPick(page);
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator("[data-recipe-photo]")).toBeVisible();
  await page.waitForTimeout(700);
  await expect(sheet.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  const close = sheet.getByRole("button", { name: "Close" });
  const [c, p, s] = [(await close.boundingBox())!, (await sheet.locator("[data-recipe-photo]").boundingBox())!, (await sheet.boundingBox())!];
  for (const b of [close]) expect(await b.evaluate((x) => getComputedStyle(x).backgroundColor), "no filled pill").toBe("rgba(0, 0, 0, 0)");
  expect(c.height).toBeLessThanOrEqual(44);
  // Round 6: "image on the left and then the title ... on the right". A left photo can't share the X's corner, so it starts
  // right under the buttons, with no further band.
  expect(p.y - (c.y + c.height), "the photo starts right under it").toBeLessThanOrEqual(8);
  expect(p.x - s.x, "photo on the left").toBeLessThanOrEqual(28);
});

test("R5-22 round 8, 'make it so it's always editable': no Edit button; fields to type in, and a link to the full editor", async ({ page }) => {
  await wheel(page);
  await openPick(page);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("tab", { name: "Ingredients" })).toBeVisible(); // round 6: the two tabs are back
  await expect(sheet.getByRole("listitem").first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(sheet.getByRole("textbox", { name: "Recipe name" })).toBeEditable();
  await expect(sheet.getByRole("textbox", { name: "Ingredient" }).first()).toBeEditable();
  await sheet.getByRole("link", { name: "Photo, meals and more" }).click();
  await page.waitForURL(/\/recipes\/\d+\?edit=1/);
});

test("R5-23 'the animation for opening the bottom sheet up can be a little better': it slides up already filled in", async ({ page }) => {
  await wheel(page);
  const title = (await page.locator('[role="option"][aria-selected="true"]').getAttribute("aria-label"))!;
  // A slow connection: the details arrive late, the title and photo must not.
  await page.route("**/*", async (r) => {
    if (r.request().method() === "POST") await new Promise((f) => setTimeout(f, 1500));
    await r.continue();
  });
  await openPick(page);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: title })).toBeVisible({ timeout: 700 });
  await expect(sheet.getByText("Opening…")).toHaveCount(0);
  const y0 = (await sheet.getByRole("heading", { name: title }).evaluate((e) => e.getBoundingClientRect().top - e.closest("[role=dialog]")!.getBoundingClientRect().top));
  await expect(sheet.getByRole("listitem").first()).toBeVisible(); // round 6: tabs, not an Ingredients heading
  const y1 = (await sheet.getByRole("heading", { name: title }).evaluate((e) => e.getBoundingClientRect().top - e.closest("[role=dialog]")!.getBoundingClientRect().top));
  expect(Math.abs(y1 - y0), "nothing jumps when the details land").toBeLessThanOrEqual(1);
});

/* ------------------------------------------------------------- Groceries --- */

test("R5-24 groceries: rows closer together, more side margin, less top margin", async ({ page }) => {
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  const m = await page.getByRole("checkbox").first().evaluate((el) => {
    let sheet: HTMLElement | null = el.parentElement;
    while (sheet && getComputedStyle(sheet).backgroundColor !== "rgb(255, 255, 255)") sheet = sheet.parentElement;
    const s = sheet!.getBoundingClientRect();
    const t = sheet!.querySelector("h1, input")!.getBoundingClientRect();
    const rows = [...sheet!.querySelectorAll("li")].map((l) => l.getBoundingClientRect());
    return { left: s.left, right: innerWidth - s.right, top: s.top, title: t.top - s.top, inner: t.left - s.left, row: Math.max(...rows.map((r) => r.height)), first: rows[0].top, last: rows.at(-1)!.bottom, n: rows.length };
  });
  expect(m.row, "row height").toBeLessThanOrEqual(46);
  expect(m.row, "still a full tap target").toBeGreaterThanOrEqual(44);
  expect(m.left).toBeGreaterThanOrEqual(16);
  expect(m.right).toBeGreaterThanOrEqual(16);
  expect(m.top, "top margin no bigger than the sides").toBeLessThanOrEqual(m.left);
  expect(m.title, "inside: top no bigger than the side").toBeLessThanOrEqual(m.inner);
  expect(m.inner).toBeGreaterThanOrEqual(20);
  // The seeded week: 5 items in 4 aisles, all visible without scrolling far.
  expect((m.last - m.first) / m.n, "px per item, headers included").toBeLessThanOrEqual(74);
});

/* ----------------------------------------------------------------- Voice --- */

/** Speech stand-ins. `captureFails`: how many recognition starts report audio-capture before it works. */
async function voice(page: Page, captureFails = 0) {
  await page.addInitScript((fails) => {
    const w = window as any;
    Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" });
    w.__log = [] as string[];
    w.__rec = { starts: 0, last: null as any };
    w.SpeechRecognition = class {
      onresult: any = null; onerror: any = null; onend: any = null;
      start() {
        w.__rec.starts++;
        w.__rec.last = this;
        w.__log.push("listen");
        if (w.__rec.starts <= fails) setTimeout(() => { this.onerror?.({ error: "audio-capture" }); this.onend?.(); }, 10);
      }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() {}
    };
    w.__emit = (t: string) => w.__rec.last.onresult({ results: [Object.assign([{ transcript: t }], { isFinal: true })] });
    w.SpeechSynthesisUtterance = class { text: string; onend: any = null; onerror: any = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, "speechSynthesis", { value: { speak(u: any) { if (u.text?.trim()) { w.__log.push("speak"); setTimeout(() => u.onend?.(), 60); } }, cancel() {} } });
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }] }) } });
    w.AudioContext = class { createAnalyser() { return { fftSize: 256, getByteTimeDomainData() {} }; } createMediaStreamSource() { return { connect() {} }; } close() { return Promise.resolve(); } };
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => ({ release: async () => {} }) } });
    let type = "auto";
    Object.defineProperty(navigator, "audioSession", { value: { get type() { return type; }, set type(v: string) { type = v; w.__log.push(`session:${v}`); } } });
  }, captureFails);
  await page.goto(`/cook/preview?${DS}`);
  await expect(orb(page)).toBeVisible();
}
const orb = (page: Page) => page.getByRole("button", { name: /listening \(hold to talk\)/ });
const starts = (page: Page) => page.evaluate(() => (window as any).__rec.starts as number);
const steps = (page: Page) => page.getByRole("group", { name: "Steps", exact: true });
const current = (page: Page) => steps(page).locator('[aria-current="step"]');

async function toSteps(page: Page) {
  const pager = page.locator('[aria-roledescription="carousel"]');
  await pager.evaluate((el) => el.scrollTo({ left: 2 * el.clientWidth, behavior: "instant" }));
  await expect.poll(() => pager.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(2);
}

test("R5-25 'the dots are really spread out': three dots close together", async ({ page }) => {
  await voice(page);
  const xs = await page.getByRole("button", { name: /^Show .* page$/ }).locator("span").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; }));
  expect(xs).toHaveLength(3);
  expect(xs[1] - xs[0]).toBeLessThanOrEqual(26);
  expect(xs[2] - xs[1]).toBeLessThanOrEqual(26);
});

test("R5-26 'no microphone found, type instead': one lost microphone is retried, and nothing ever says to type", async ({ page }) => {
  await voice(page, 1);
  await orb(page).click();
  await expect.poll(() => starts(page), { timeout: 4000 }).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(400);
  await expect(page.getByRole("button", { name: /^Stop listening/ })).toBeVisible();
  await page.evaluate(() => (window as any).__emit("next step"));
  await expect(page.getByText("next step", { exact: true })).toBeVisible();
  await expect(page.getByText(/type instead|no microphone/i)).toHaveCount(0);
});

test("R5-27 when the microphone really is gone it stops and says to tap the orb", async ({ page }) => {
  await voice(page, 99);
  await orb(page).click();
  await expect(page.getByRole("button", { name: /^Start listening/ })).toBeVisible();
  await expect(page.getByText(/tap the orb/i)).toBeVisible();
  await expect(page.getByText(/\btype\b/i)).toHaveCount(0);
  const n = await starts(page);
  await page.waitForTimeout(3000);
  expect(await starts(page), "no endless retrying").toBe(n);
  await orb(page).click(); // and tapping does try again
  await expect.poll(() => starts(page)).toBeGreaterThan(n);
});

test("R5-28 a reply is played as media, and the microphone gets the audio session back before it listens again", async ({ page }) => {
  await voice(page);
  await orb(page).click();
  await expect.poll(() => starts(page)).toBe(1);
  await page.evaluate(() => (window as any).__emit("next step"));
  await expect.poll(() => starts(page), { timeout: 5000 }).toBeGreaterThanOrEqual(2);
  const log = await page.evaluate(() => (window as any).__log as string[]);
  const speak = log.lastIndexOf("speak");
  const listen = log.lastIndexOf("listen");
  const lastSet = (end: number) => log.slice(0, end).filter((x) => x.startsWith("session:")).at(-1);
  expect(speak).toBeGreaterThan(0);
  expect(listen).toBeGreaterThan(speak);
  expect(lastSet(speak)).toBe("session:playback");
  expect(lastSet(listen)).toBe("session:auto");
});

test("R5-29 'see all the steps on one page, and then tapping should highlight a new one'", async ({ page }) => {
  await voice(page);
  await toSteps(page);
  const items = steps(page).getByRole("listitem");
  await expect(items).toHaveCount(5);
  await expect(current(page)).toHaveCount(1);
  await expect(current(page)).toContainText("Cook the quinoa");
  const look = (l: Locator) => l.evaluate((e) => { const s = getComputedStyle(e); return `${s.backgroundColor}|${s.color}`; });
  expect(await look(items.nth(0)), "the current step looks different").not.toBe(await look(items.nth(1)));
  await current(page).click(); // tap the page: next one
  await expect(current(page)).toContainText("Season the chicken");
  await items.nth(3).click(); // tap a step: that one
  await expect(current(page)).toContainText("Wilt the spinach");
  // The highlighted step is brought into view, and the pager stays on Steps.
  await page.waitForTimeout(500);
  const [c, p] = [(await current(page).boundingBox())!, (await steps(page).boundingBox())!];
  expect(c.y).toBeGreaterThanOrEqual(p.y - 1);
  expect(c.y + Math.min(c.height, 60)).toBeLessThanOrEqual(p.y + p.height + 1);
  expect(await page.locator('[aria-roledescription="carousel"]').evaluate((el) => el.scrollLeft / el.clientWidth)).toBeCloseTo(2, 1);
});

// R5-30 ('a labelled Next step button, always on screen') retired: round 6 "I think like the next step button feels busy.
// Let's get rid of that." Moving on by tap, scroll and keys is R6-3 to R6-7 in feedback-r6a.spec.ts.
