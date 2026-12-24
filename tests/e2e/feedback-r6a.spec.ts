/**
 * Feedback round 6a (2026-12-22): voice steps, Plan, groceries, lunch and dinner labels.
 * Contract:
 *  Voice, Steps page: no Next step / Previous step buttons. Every step has the same type size; the current one
 *   (aria-current="step") has the highlight. Scrolling the list by hand moves the highlight; a tap on the current step
 *   or empty space goes to the next, and after the last one back to the first. Arrow keys work on region "All steps".
 *  Plan: swipe Skip is grey; each dish is offered once in the swap sheet; in-card Swap and Skip have a fill.
 *  Groceries: one list, no aisle headings, no lines, no "to buy" count; the add row is an empty bullet (data-add-bullet).
 *  Labels: "Lunch" and "Dinner" are separate everywhere; in the editor they are linked (one shared pool).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));

/* ----------------------------------------------------------------- Voice --- */
const pageSteps = (page: Page) => page.getByRole("group", { name: "Steps", exact: true });
const list = (page: Page) => page.getByRole("region", { name: "All steps" });
const items = (page: Page) => list(page).getByRole("listitem");
const current = (page: Page) => list(page).locator('[aria-current="step"]');
const at = (page: Page) => current(page).getAttribute("data-step").then(Number);

async function steps(page: Page) {
  await page.goto(`/cook/preview?${DS}`);
  const pager = page.locator('[aria-roledescription="carousel"]');
  await expect(pager).toBeVisible();
  await pager.evaluate((el) => el.scrollTo({ left: 2 * el.clientWidth, behavior: "instant" }));
  await expect.poll(() => pager.evaluate((el) => Math.round(el.scrollLeft / el.clientWidth))).toBe(2);
  await expect(items(page)).toHaveCount(5);
  await page.waitForTimeout(400);
}
const overList = async (page: Page) => {
  const b = (await list(page).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  return b;
};

test("R6-1 no Next or back button on the Steps page", async ({ page }) => {
  await steps(page);
  await expect(current(page)).toHaveCount(1);
  await expect(pageSteps(page).getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /next step|previous step/i })).toHaveCount(0);
});

test("R6-2 the other steps are quieter: same type size as the current one, no fill, still readable", async ({ page }) => {
  await steps(page);
  const look = await items(page).evaluateAll((els) => els.map((e) => { const s = getComputedStyle(e); return { size: s.fontSize, weight: s.fontWeight, pad: s.paddingTop, bg: s.backgroundColor, color: s.color }; }));
  expect(new Set(look.map((l) => `${l.size}|${l.weight}|${l.pad}`)).size, "one size for all").toBe(1);
  expect(look[0].bg).toBe("rgb(239, 235, 192)");
  const lum = (c: string) => { const [r, g, b] = c.match(/[\d.]+/g)!.map(Number).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (const l of look.slice(1)) {
    expect(l.bg).toBe("rgba(0, 0, 0, 0)");
    expect(lum(l.color), "quieter than the current step").toBeGreaterThan(lum(look[0].color));
    expect(1.05 / (lum(l.color) + 0.05), "contrast on white").toBeGreaterThanOrEqual(4.5);
  }
});

test("R6-3 scrolling the steps moves the highlight, one way and back", async ({ page }) => {
  await steps(page);
  await overList(page);
  await page.mouse.wheel(0, 130);
  await page.waitForTimeout(700);
  const down = await at(page);
  expect(down).toBeGreaterThan(0);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(700);
  expect(await at(page), "the end of the scroll is the last step").toBe(4);
  await page.mouse.wheel(0, -3000);
  await page.waitForTimeout(700);
  expect(await at(page)).toBe(0);
});

test("R6-4 a finger scroll moves the highlight and leaves the list where the finger left it", async ({ page }) => {
  await steps(page);
  const b = await overList(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.synthesizeScrollGesture", { x: b.x + b.width / 2, y: b.y + b.height * 0.7, yDistance: -150, gestureSourceType: "touch", speed: 600 });
  await expect.poll(() => at(page)).toBeGreaterThan(0);
  const [n, top] = [await at(page), await list(page).evaluate((e) => e.scrollTop)];
  expect(top).toBeGreaterThan(80);
  await page.waitForTimeout(600);
  expect(await at(page)).toBe(n);
  expect(Math.abs((await list(page).evaluate((e) => e.scrollTop)) - top), "no jump after").toBeLessThanOrEqual(2);
});

test("R6-5 a tap goes on exactly one step and stays there; after the last it starts again", async ({ page }) => {
  await steps(page);
  for (const want of [1, 2, 3, 4, 0]) {
    await current(page).click();
    expect(await at(page)).toBe(want);
    await page.waitForTimeout(900); // the glide must not move the highlight
    expect(await at(page), "still there once it settles").toBe(want);
    await expect(current(page)).toBeInViewport({ ratio: 0.9 });
  }
});

test("R6-6 Made it is offered on the last step, once", async ({ page }) => {
  await steps(page);
  const made = page.getByRole("button", { name: "Made it" });
  await expect(made).toHaveCount(0);
  await items(page).nth(4).click();
  await expect(made).toHaveCount(1);
  await expect(made).toBeInViewport({ ratio: 1 });
});

test("R6-7 arrow keys move between steps", async ({ page }) => {
  await steps(page);
  await list(page).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await at(page)).toBe(2);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(700);
  expect(await at(page)).toBe(1);
});

/* ------------------------------------------------------------------ Plan --- */
async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}
async function swipeLeft(page: Page, card: Locator) {
  await card.scrollIntoViewIfNeeded();
  const b = (await card.boundingBox())!;
  const [x0, y] = [b.x + b.width - 30, b.y + 50];
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 - (190 * i) / 12, y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await page.waitForTimeout(450);
}
const rgb = (c: string) => c.match(/[\d.]+/g)!.map(Number);

test("R6-8 'make skip a different color, like a gray'", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  await swipeLeft(page, card);
  const s = await card.locator('[data-swipe-action="skip"]').evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, color: c.color }; });
  const [r, g, b] = rgb(s.bg);
  expect(Math.max(r, g, b) - Math.min(r, g, b), "grey").toBeLessThanOrEqual(12);
  expect(r, "not black").toBeGreaterThan(150);
  expect(r, "not white").toBeLessThan(230);
  expect(rgb(s.color)[0]).toBeLessThan(60);
  expect(await card.locator('[data-swipe-action="swap"]').evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(s.bg);
});

test("R6-9 the swap sheet never repeats a dish, and never hides one because its first copy is on the same day", async ({ page }) => {
  sql("update plan_meals set title = 'Lunch of ' || split_part(plan_key, '-', 1) where period = 'lunch' and status = 'queued'");
  sql("update plan_meals set title = 'Lentil bowl' where title in ('Lunch of thu', 'Lunch of fri', 'Lunch of sat')");
  // One copy lands on Wednesday itself: it can't be traded, the others can.
  sql("update plan_meals set date = (select date from plan_meals where title = 'Lunch of wed') where plan_key like 'thu%' and title = 'Lentil bowl'");
  await plan(page);
  const card = page.locator('article[aria-label="Lunch: Lunch of wed"]');
  await swipeLeft(page, card);
  await card.locator('[data-swipe-action="swap"]').click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: /Lentil bowl/ })).toHaveCount(1);
  await expect(sheet.getByRole("button", { name: /Lentil bowl/ })).toContainText("Friday");
  const titles = await sheet.locator("li button span.font-medium").allInnerTexts();
  expect(titles.length).toBeGreaterThan(1);
  expect(new Set(titles.map((t) => t.trim().toLowerCase())).size).toBe(titles.length);
});

test("R6-10 in-card Swap and Skip are visible buttons on every card colour", async ({ page }) => {
  await plan(page);
  const cards = page.locator("article");
  const seen = new Set<string>();
  for (let i = 0; i < (await cards.count()) && seen.size < 3; i++) {
    const card = cards.nth(i);
    const label = (await card.getAttribute("aria-label"))!.split(":")[0];
    if (seen.has(label)) continue;
    seen.add(label);
    const toggle = card.locator("[data-meal-toggle]");
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    await page.waitForTimeout(400);
    for (const name of ["Swap", "Skip"]) {
      const m = await card.getByRole("button", { name, exact: true }).evaluate((el) => {
        const nums = (c: string) => c.match(/[\d.]+/g)!.map(Number);
        const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
        const paint = (c: string) => { cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); };
        const read = () => [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3);
        let p = el.parentElement!;
        while (/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(p).backgroundColor)) p = p.parentElement!;
        paint(getComputedStyle(p).backgroundColor);
        const under = read();
        paint(getComputedStyle(el).backgroundColor);
        const fill = read();
        const lum = (v: number[]) => { const [r, g, b] = v.map((n) => { const x = n / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
        const text = nums(getComputedStyle(el).color).slice(0, 3);
        return { fill: ratio(fill, under), text: ratio(text, fill), h: el.getBoundingClientRect().height };
      });
      expect(m.fill, `${label} ${name}: the button stands out from the card`).toBeGreaterThanOrEqual(1.2);
      expect(m.text, `${label} ${name}: label contrast`).toBeGreaterThanOrEqual(7);
      expect(m.h).toBeGreaterThanOrEqual(44);
    }
  }
  expect(seen.size).toBeGreaterThanOrEqual(2);
});

test("R6-11 Import week has no icon", async ({ page }) => {
  await plan(page);
  const link = page.getByRole("link", { name: "Plan next week" });
  await expect(link).toBeVisible();
  await expect(link.locator("svg")).toHaveCount(0);
});

/* ------------------------------------------------------------- Groceries --- */
async function groceries(page: Page) {
  await pinClock(page);
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("checkbox").first()).toBeVisible();
}
const names = (page: Page) => page.getByRole("checkbox").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")!));

test("R6-12 groceries: no aisle sections, lines or count; only her own items are set apart (round 8)", async ({ page }) => {
  await groceries(page);
  await expect(page.getByRole("checkbox")).toHaveCount(5);
  await expect(page.getByText("Produce", { exact: true })).toHaveCount(0);
  await expect(page.locator("section h2")).toHaveText(["My items"]);
  await expect(page.getByText(/\bto buy\b/)).toHaveCount(0);
  const lines = await page.locator("section li").evaluateAll((els) => els.filter((e) => {
    const [s, a, b] = [getComputedStyle(e), getComputedStyle(e, "::after"), getComputedStyle(e, "::before")];
    return parseFloat(s.borderBottomWidth) > 0 || parseFloat(s.borderTopWidth) > 0 || a.content !== "none" || b.content !== "none";
  }).length);
  expect(lines).toBe(0);
  const addLine = await page.getByLabel("Add to list").evaluate((e) => parseFloat(getComputedStyle(e.parentElement!).borderBottomWidth));
  expect(addLine).toBe(0);
  // The rows sit together: no gaps left where the sections were.
  const ys = await page.locator("section ul").first().locator("li").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
  for (let i = 1; i < ys.length; i++) expect(ys[i][0] - ys[i - 1][1]).toBeLessThanOrEqual(1);
});

test("R6-13 groceries: an empty bullet instead of 'Add an item', and it adds", async ({ page }) => {
  await groceries(page);
  await expect(page.getByText("Add an item")).toHaveCount(0);
  await expect(page.getByPlaceholder(/add an item/i)).toHaveCount(0);
  const bullet = page.locator("[data-add-bullet]");
  const [a, b] = [(await bullet.boundingBox())!, (await page.getByRole("checkbox").first().locator("span").first().boundingBox())!];
  expect(Math.abs(a.x - b.x), "in line with the other bullets").toBeLessThanOrEqual(1);
  expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(1);
  expect(a.y, "round 8: the blank line is the next one down").toBeGreaterThan(b.y);
  await expect(bullet.locator("svg")).toHaveCount(0);
  await bullet.click();
  const add = page.getByLabel("Add to list");
  await expect(add).toBeFocused();
  await add.fill("Oat milk");
  await add.press("Enter");
  await expect(page.getByRole("checkbox", { name: /oat milk/i })).toBeVisible();
  expect((await names(page)).at(-1), "round 8: a new item goes to the end, under My items").toMatch(/oat milk/i);
});

test("R6-14 groceries: a checked item goes to the very bottom of the list", async ({ page }) => {
  await groceries(page);
  const [first] = await names(page);
  await page.getByRole("checkbox").first().click();
  await expect.poll(async () => (await names(page)).at(-1)).toBe(first);
});

/* ---------------------------------------------------------------- Labels --- */
const mainId = () => sql("select id from recipes where meal_periods = '{main}' limit 1");

test("R6-15 the recipe page says Lunch and Dinner separately", async ({ page }) => {
  const id = mainId();
  await page.goto(`/recipes/${id}?${DS}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(/Lunch & Dinner/)).toHaveCount(0);
  await expect(page.locator("header").getByText("Lunch", { exact: true })).toBeVisible();
  await expect(page.locator("header").getByText("Dinner", { exact: true })).toBeVisible();
});

test("R6-16 the editor has a Lunch and a Dinner chip, linked, and nothing else in the database changes", async ({ page }) => {
  const id = mainId();
  await page.goto(`/recipes/${id}?${DS}`);
  await page.getByRole("button", { name: "Edit" }).click();
  const meals = page.getByRole("group", { name: "Meals" });
  const chip = (n: string) => meals.getByRole("button", { name: n, exact: true });
  await expect(meals.getByRole("button")).toHaveText(["Breakfast", "Lunch", "Dinner", "Snack"]);
  for (const n of ["Lunch", "Dinner"]) await expect(chip(n)).toHaveAttribute("aria-pressed", "true");
  await chip("Breakfast").click();
  await chip("Dinner").click();
  for (const n of ["Lunch", "Dinner"]) await expect(chip(n)).toHaveAttribute("aria-pressed", "false");
  await chip("Lunch").click();
  for (const n of ["Lunch", "Dinner"]) await expect(chip(n)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^(save|done)/i }).first().click();
  await expect.poll(() => sql(`select array_to_string(array(select unnest(meal_periods) order by 1), ',') from recipes where id = ${id}`)).toBe("breakfast,main");
});
