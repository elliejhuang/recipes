/**
 * Feedback round 6b (2026-12-22): the recipe sheet, the Ingredients/Steps tabs, and "Your week".
 * Contract:
 *  Tabs: plain text over one divider line, the active one dark; the same component on Plan cards and the recipe sheet
 *   (tablist "Meal details" / "Recipe details").
 *  Recipe sheet: photo left, name, tags and calories right. A slot with choices is group "Choose one", buttons with
 *   aria-pressed; picking one replaces the other, saves, and moves the calories.
 *  Your week: [data-about] is one grey box; button "About me"; button "Change photo" is the photo itself. Inside, rows
 *   "Goals" and "Activity" open in place; group "Goals" has tiles with icons and textbox "Other goal"; radiogroup
 *   "Activity"; spinbutton "Weight"; textboxes "Food I like", "Food I avoid".
 *  Text boxes carry their label as filler text: "How last week went", "Leftover ingredients", "Additional notes".
 *  Other factors: checkboxes "Include season", "Include cycle phase" left of the pill dropdowns "Season", "Cycle phase".
 *  "Additional media": dashed camera square, button "Add photos"; photos beside it, each with "Remove <name>".
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery, pickFromPill } from "./helpers";

test.beforeEach(() => reseed());
const sql = (q: string) => sandboxQuery(q.replace(/\s+/g, " "));
const RED = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='30'%3E%3Crect width='40' height='30' fill='%23c33'/%3E%3C/svg%3E";
const box = async (l: Locator) => (await l.boundingBox())!;
const CLEAR = "rgba(0, 0, 0, 0)";

/* ---------------------------------------------------------- Recipe sheet --- */
const DISH = "Lemon herb roast chicken";
/** The wheel shows recipes she saved herself, so this one gets a choice: chicken (chosen) or turkey. */
const giveChoice = () => {
  sql(`update ingredients set raw = '600 g chicken thighs', name = 'chicken thighs', slot = 'bird', selected = true where id = (select min(id) from ingredients where recipe_id = (select id from recipes where title = '${DISH}'))`);
  sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) select recipe_id, '600 g turkey breast', 'turkey breast', 'bird', false, position from ingredients where slot = 'bird'`);
};

async function sheet(page: Page, title = DISH) {
  // Only this dish is on the wheel, so it is the one picked.
  sql(`update recipes set meal_periods = '{}' where id <> (select id from recipes where title = '${title}')`);
  sql(`update recipes set meal_periods = '{main}', image_url = '${RED.replace(/'/g, "''")}' where id = (select id from recipes where title = '${title}')`);
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await page.getByRole("option", { name: new RegExp(title) }).first().waitFor();
  const picked = page.locator('[role="option"][aria-selected="true"]');
  if (!(await picked.getAttribute("aria-label"))?.includes(title)) await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(700);
  await picked.click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("tab", { name: "Ingredients" })).toBeVisible();
  await page.waitForTimeout(600);
  return d;
}
const choices = (d: Locator) => d.getByRole("group", { name: "Choose one" });
// Round 8: a choice is a plain row; its button opens the group.
const openChoice = (d: Locator, name: RegExp) => d.getByRole("button", { name, expanded: false }).click();
const picks = () => sql(`select string_agg(raw, '|' order by position) from ingredients where selected and slot = 'bird' and recipe_id = (select id from recipes where title = '${DISH}')`);

test("R6-20 recipe sheet: photo on the left, then title, tags and calories beside it", async ({ page }) => {
  const d = await sheet(page);
  const [p, t, tag, kcal, x] = [await box(d.locator("[data-recipe-photo]")), await box(d.getByRole("heading", { name: DISH })), await box(d.getByText("lunch", { exact: true })), await box(d.getByText(/\d+ kcal/)), await box(d.getByRole("button", { name: "Close" }))];
  expect(Math.abs(p.width - p.height), "still round").toBeLessThanOrEqual(1);
  for (const [n, b] of [["title", t], ["tags", tag], ["calories", kcal]] as const) {
    expect(b.x, `${n} is right of the photo`).toBeGreaterThanOrEqual(p.x + p.width + 8);
    expect(b.y + b.height, `${n} sits beside the photo`).toBeLessThanOrEqual(p.y + p.height + 24);
  }
  expect(t.y).toBeLessThan(tag.y);
  expect(tag.y).toBeLessThan(kcal.y);
  expect(p.y, "clear of Edit and the X").toBeGreaterThanOrEqual(x.y + x.height - 8);
  expect(p.x).toBeLessThanOrEqual(28);
});

const tabLook = (list: Locator) => list.evaluate((el) => {
  const s = getComputedStyle(el);
  const tabs = [...el.querySelectorAll<HTMLElement>('[role="tab"]')].map((t) => { const c = getComputedStyle(t); return { bg: c.backgroundColor, color: c.color, size: c.fontSize, on: t.getAttribute("aria-selected"), h: t.getBoundingClientRect().height }; });
  return { bg: s.backgroundColor, radius: s.borderTopLeftRadius, line: parseFloat(s.borderBottomWidth), tabs };
});
const dark = (c: string) => c.match(/[\d.]+/g)!.slice(0, 3).map(Number).reduce((a, b) => a + b, 0);

test("R6-21 the tabs are text over a divider line, dark and inactive, the same on the cards and the sheet", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const card = page.locator("article").first();
  await card.locator("[data-meal-toggle]").click();
  const a = card.getByRole("tablist", { name: "Meal details" });
  await expect(a).toBeVisible();
  await page.waitForTimeout(500);
  const onCard = await tabLook(a);
  const d = await sheet(page);
  const onSheet = await tabLook(d.getByRole("tablist", { name: "Recipe details" }));
  for (const [n, l] of [["card", onCard], ["sheet", onSheet]] as const) {
    expect(l.bg, `${n}: no pill behind`).toBe(CLEAR);
    expect(l.line, `${n}: divider line`).toBeGreaterThan(0);
    expect(l.tabs).toHaveLength(2);
    for (const t of l.tabs) {
      expect(t.bg, `${n}: no pill on a tab`).toBe(CLEAR);
      expect(t.h, `${n}: tap size`).toBeGreaterThanOrEqual(44);
    }
    const [on, off] = [l.tabs.find((t) => t.on === "true")!, l.tabs.find((t) => t.on === "false")!];
    expect(dark(on.color), `${n}: the active one is darker`).toBeLessThan(dark(off.color));
  }
  expect(onSheet.tabs.map((t) => [t.size, t.color])).toEqual(onCard.tabs.map((t) => [t.size, t.color]));
});

test("R6-22 Steps shows how to make it, and Ingredients comes back", async ({ page }) => {
  sql(`update recipes set method = E'Heat the oven.\\nSear the chicken.' where title = '${DISH}'`);
  const d = await sheet(page);
  const panel = d.getByRole("tabpanel");
  await expect(panel).toContainText("lemon");
  await d.getByRole("tab", { name: "Steps" }).click();
  await expect(panel).toContainText("Sear the chicken.");
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  await expect(panel.getByText("lemon")).toHaveCount(0);
  await d.getByRole("tab", { name: "Steps" }).press("ArrowLeft");
  await expect(panel).toContainText("lemon");
});

test("R6-23 'I want to be able to tap between ingredient choices': one replaces the other, the calories follow, and it is kept", async ({ page }) => {
  giveChoice();
  const d = await sheet(page);
  await openChoice(d, /chicken thighs/);
  const [a, b] = [choices(d).getByRole("button", { name: /chicken thighs/ }), choices(d).getByRole("button", { name: /turkey breast/ })];
  await expect(a).toHaveAttribute("aria-pressed", "true");
  await expect(b).toHaveAttribute("aria-pressed", "false");
  const kcal = d.getByText(/\d+ kcal/);
  const before = await kcal.innerText();
  await b.click();
  await openChoice(d, /turkey breast/); // picking closes it
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(a).toHaveAttribute("aria-pressed", "false");
  await expect(kcal).not.toHaveText(before);
  await expect.poll(picks).toBe("600 g turkey breast");
  await b.click(); // tapping the chosen one keeps it: there is always one
  await openChoice(d, /turkey breast/);
  await expect(b).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(600);
  expect(picks()).toBe("600 g turkey breast");
  await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toHaveCount(0);
  await page.locator('[role="option"][aria-selected="true"]').click();
  await openChoice(page.getByRole("dialog"), /turkey/);
  await expect(choices(page.getByRole("dialog")).getByRole("button", { name: /turkey/ })).toHaveAttribute("aria-pressed", "true");
});

test("R6-24 'fix the vodka sauce parm cheese line, and the peas and pasta overlapping': choice rows never overlap or run off, even with long names", async ({ page }) => {
  giveChoice();
  const rid = `(select id from recipes where title = '${DISH}')`;
  const add = (slot: string, raws: string[], from: number) => raws.forEach((r, i) => sql(`insert into ingredients (recipe_id, raw, name, slot, selected, position) values (${rid}, '${r}', '${r.replace(/^[\d ]*(tbsp|cup) /, "")}', '${slot}', ${i === 0}, ${from + i})`));
  add("sauce", ["1 tbsp vodka sauce", "1 tbsp parm cheese"], 50);
  add("side", ["1 cup peas", "1 cup pasta"], 60);
  add("long", ["1 cup slow roasted cherry tomatoes in garlic oil with thyme", "1 cup jarred sun dried tomatoes, drained and sliced very thin", "1 cup corn"], 70);
  const d = await sheet(page);
    // Round 8: each choice is a row that opens. All four are opened, then nothing may overlap, run off or be cut.
  const rows = d.getByRole("tabpanel").locator("button[aria-expanded]");
  await expect(rows).toHaveCount(4);
  for (const r of await rows.all()) await r.click();
  await expect(choices(d)).toHaveCount(4);
  await page.waitForTimeout(500);
  const m = await d.getByRole("tabpanel").evaluate((panel) => {
    const box = panel.getBoundingClientRect();
    const items = [...panel.querySelectorAll("li")].map((l) => l.getBoundingClientRect());
    const btns = [...panel.querySelectorAll("button")].map((b) => ({ r: b.getBoundingClientRect(), cut: b.scrollWidth > b.clientWidth + 1 }));
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    let over = 0;
    btns.forEach((x, i) => btns.slice(i + 1).forEach((y) => { if (hit(x.r, y.r)) over++; }));
    return { gaps: items.slice(1).map((r, i) => r.top - items[i].bottom), over, cut: btns.filter((b) => b.cut).length, off: btns.filter((b) => b.r.right > box.right + 0.5 || b.r.left < box.left - 0.5).length, right: Math.max(...[...panel.querySelectorAll('[role="group"] button')].map((b) => b.getBoundingClientRect().right)), vw: innerWidth, h: Math.min(...[...panel.querySelectorAll('[role="group"] button')].map((b) => b.getBoundingClientRect().height)), wide: document.documentElement.scrollWidth > innerWidth };
  });
  expect(m.over, "no two buttons overlap").toBe(0);
  expect(Math.min(...m.gaps), "rows don't run into each other").toBeGreaterThanOrEqual(0);
  expect(m.cut, "no name is cut off").toBe(0);
  expect(m.off, "nothing runs off the side").toBe(0);
  expect(m.h).toBeGreaterThanOrEqual(44);
  expect(m.wide).toBe(false);
  expect(m.right).toBeLessThanOrEqual(m.vw - 16);
  // Amounts share a column, like the cards.
  const xs = await d.getByRole("tabpanel").locator("li > :first-child").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(xs).size).toBe(1);
});

test("R6-25 the title and photo are there from the first frame and don't move when the rest lands", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("option").first()).toBeVisible();
  const title = (await page.locator('[role="option"][aria-selected="true"]').getAttribute("aria-label"))!;
  await page.route("**/*", async (r) => {
    if (r.request().method() === "POST") await new Promise((f) => setTimeout(f, 1500));
    await r.continue();
  });
  await page.locator('[role="option"][aria-selected="true"]').click();
  const d = page.getByRole("dialog");
  const h = d.getByRole("heading", { name: title });
  await expect(h).toBeVisible({ timeout: 700 });
  const y = () => h.evaluate((e) => e.getBoundingClientRect().top - e.closest("[role=dialog]")!.getBoundingClientRect().top);
  const y0 = await y();
  await expect(d.getByRole("tabpanel").getByRole("listitem").first()).toBeVisible();
  expect(Math.abs((await y()) - y0)).toBeLessThanOrEqual(1);
});

/* ------------------------------------------------------------- Your week --- */
const KEY = "recipe-box:week-checkin@1";
async function week(page: Page, saved?: unknown) {
  await pinClock(page);
  await page.addInitScript(
    ([k, v]) => {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => void ((window as any).__copied = String(t)) } });
      if (v && !localStorage.getItem(k)) localStorage.setItem(k, v);
    },
    [KEY, saved ? JSON.stringify(saved) : ""] as const,
  );
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible();
}
async function copied(page: Page) {
  await page.evaluate(() => void ((window as any).__copied = ""));
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied as string)).not.toBe("");
  return page.evaluate(() => (window as any).__copied as string);
}
const kept = async (page: Page) => { await page.waitForTimeout(900); await page.reload(); await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible(); };
const about = (page: Page) => page.getByRole("button", { name: "About me", exact: true });
const goalsRow = (page: Page) => page.getByRole("button", { name: /^Goals/ });
const goals = (page: Page) => page.getByRole("group", { name: "Goals" });
const openGoals = async (page: Page) => { await about(page).click(); await goalsRow(page).click(); await expect(goals(page)).toBeVisible(); await page.waitForTimeout(450); };

test("R6-30 'About me' is one grey rounded box that drops open, closed by default", async ({ page }) => {
  await week(page);
  const b = page.locator("[data-about]");
  await expect(about(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText("Profile", { exact: true })).toHaveCount(0);
  const look = await b.evaluate((e) => { const s = getComputedStyle(e); return { bg: s.backgroundColor, r: parseFloat(s.borderTopLeftRadius) }; });
  expect(look.bg).toBe("rgb(245, 245, 247)");
  expect(look.r).toBeGreaterThanOrEqual(16);
  const closed = await box(b);
  expect(closed.height).toBeLessThanOrEqual(84);
  // The arrow belongs to the box: at its right edge, level with the words.
  const arrow = await box(about(page).locator("svg").last());
  expect(closed.x + closed.width - (arrow.x + arrow.width)).toBeLessThanOrEqual(24);
  expect(Math.abs(arrow.y + arrow.height / 2 - (closed.y + closed.height / 2))).toBeLessThanOrEqual(2);
  await about(page).click();
  await page.waitForTimeout(500);
  const open = await box(b);
  expect(open.height).toBeGreaterThan(closed.height + 150);
  for (const l of [goalsRow(page), page.getByRole("button", { name: /^Activity/ }), page.getByRole("spinbutton", { name: "Weight" }), page.getByRole("textbox", { name: "Food I like" }), page.getByRole("textbox", { name: "Food I avoid" })]) {
    await expect(l).toBeVisible();
    const r = await box(l);
    expect(r.y + r.height, "inside the grey box").toBeLessThanOrEqual(open.y + open.height + 1);
  }
});

test("R6-31 tapping the photo itself changes it, open or closed, and it is kept", async ({ page }) => {
  await week(page);
  const photo = page.getByRole("button", { name: "Change photo" });
  const p = await box(photo);
  expect(Math.min(p.width, p.height)).toBeGreaterThanOrEqual(44);
  expect(Math.abs(p.width - p.height)).toBeLessThanOrEqual(1);
  const chooser = page.waitForEvent("filechooser");
  await photo.click();
  await (await chooser).setFiles({ name: "me.svg", mimeType: "image/svg+xml", buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#c33"/></svg>`) });
  await page.getByRole("button", { name: "Save photo" }).click();
  await expect(photo.locator("img")).toBeVisible();
  await expect(about(page)).toHaveAttribute("aria-expanded", "false");
  await kept(page);
  await expect(photo.locator("img")).toBeVisible();
});

test("R6-32 goals: icon tiles you can combine, plus a full-width Other you type in; kept and copied", async ({ page }) => {
  await week(page);
  await openGoals(page);
  const tiles = goals(page).getByRole("button");
  await expect(tiles).toHaveText(["Lose fat", "Build muscle", "More energy", "Maintain"]);
  for (const t of await tiles.all()) {
    await expect(t.locator("svg")).not.toHaveCount(0);
    expect((await box(t)).height).toBeGreaterThanOrEqual(44);
  }
  const [t0, t1] = [await box(tiles.nth(0)), await box(tiles.nth(1))];
  expect(t1.y - (t0.y + t0.height), "round 8, spacier: one to a row with air between").toBeGreaterThanOrEqual(12);
  const other = goals(page).getByRole("textbox", { name: "Other goal" });
  const o = await box(goals(page).locator("[data-other-goal]"));
  expect(o.width, "Other is as wide as the choices").toBeGreaterThanOrEqual(t0.width - 2);
  await tiles.nth(0).click();
  await tiles.nth(1).click();
  await other.fill("Cook more at home");
  const bg = (l: Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await bg(tiles.nth(0)), "chosen tiles are coloured").not.toBe(await bg(tiles.nth(2)));
  await kept(page);
  await openGoals(page);
  await expect(tiles.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(other).toHaveValue("Cook more at home");
  expect(await copied(page)).toMatch(/^Goals: Lose fat, Build muscle, Cook more at home$/m);
  await other.fill("");
  expect(await copied(page)).toMatch(/^Goals: Lose fat, Build muscle$/m);
});

test("R6-33 folded, the goals that fit on one line show as styled tags with icons, then how many more; they never spill (round 9)", async ({ page }) => {
  await week(page, { goals: ["Lose fat", "Build muscle", "More energy", "Maintain"], otherGoal: "Train for a half marathon in the spring" });
  await about(page).click();
  await page.waitForTimeout(450);
  const row = goalsRow(page);
  const tags = row.locator("[data-goal-tag]");
  await expect(tags).toHaveCount(2);
  expect(await tags.first().evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(CLEAR);
  await expect(tags.first().locator("svg")).toHaveCount(1);
  await expect(row).toContainText("+3 more");
  const [b, t] = [await box(page.locator("[data-about]")), await box(tags.last())];
  expect(t.x + t.width).toBeLessThanOrEqual(b.x + b.width);
  await row.click();
  await expect(tags).toHaveCount(0); // open, the tiles say it
});

test("R6-34 goals, activity, weight and food look like one set", async ({ page }) => {
  await week(page);
  await about(page).click();
  await page.waitForTimeout(450);
  const labels = ["Goals", "Activity", "Weight", "Food I like", "Food I avoid"].map((t) => page.locator("[data-about]").getByText(t, { exact: true }).first());
  const looks = await Promise.all(labels.map((l) => l.evaluate((e) => { const s = getComputedStyle(e); return { f: `${s.fontSize}|${s.fontWeight}|${s.color}`, x: Math.round(e.getBoundingClientRect().left) }; })));
  expect(new Set(looks.map((l) => l.f)).size, "one text style").toBe(1);
  expect(new Set(looks.map((l) => l.x)).size, "one left edge").toBe(1);
  const w = page.getByRole("spinbutton", { name: "Weight" });
  expect(await w.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), "no giant number").toBeLessThanOrEqual(17);
  await w.fill("138");
  await page.getByRole("textbox", { name: "Food I like" }).fill("Lemony salads");
  await page.getByRole("textbox", { name: "Food I avoid" }).fill("Cilantro");
  await page.getByRole("button", { name: /^Activity/ }).click();
  await page.getByRole("radiogroup", { name: "Activity" }).getByRole("radio", { name: "Active", exact: true }).click();
  await kept(page);
  const text = await copied(page);
  for (const v of ["Weight: 138 lb", "Activity level: Active", "Food preferences: Lemony salads", "Foods to avoid: Cilantro"]) expect(text).toContain(v);
});

test("R6-35 labels sit inside the boxes as filler text, close together, with 'Leftover ingredients' on one line", async ({ page }) => {
  await week(page);
  const names = ["How last week went", "Leftover ingredients", "Additional notes"];
  for (const n of names) {
    const t = page.getByRole("textbox", { name: n });
    await expect(t).toHaveAttribute("placeholder", n);
    await expect(page.getByRole("heading", { name: n })).toHaveCount(0);
  }
  await expect(page.getByText(/What do you have left over/)).toHaveCount(0);
  const [a, b] = [await box(page.getByRole("textbox", { name: names[0] })), await box(page.getByRole("textbox", { name: names[1] }))];
  expect(b.y - (a.y + a.height)).toBeLessThanOrEqual(16);
  // r7: "just double the size". The label still has to fit on one line.
  expect(b.height, "double height").toBeGreaterThanOrEqual(100);
  expect(b.height).toBeLessThanOrEqual(130);
  expect(await page.getByRole("textbox", { name: names[1] }).evaluate((e: HTMLTextAreaElement) => { const s = getComputedStyle(e); const c = document.createElement("canvas").getContext("2d")!; c.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; return c.measureText(e.placeholder).width <= e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); }), "one line").toBe(true);
  await page.getByRole("textbox", { name: names[0] }).fill("Hungry by 3pm");
  await page.getByRole("textbox", { name: names[1] }).fill("Half a pot of chili");
  await page.getByRole("textbox", { name: names[2] }).fill("Friends over on Friday");
  await kept(page);
  const text = await copied(page);
  for (const v of ["How last week went: Hungry by 3pm", "Leftovers to use: Half a pot of chili", "Additional notes: Friends over on Friday"]) expect(text).toContain(v);
});

test("R6-36 season and cycle: a small select button on the left and a coloured pill with an icon", async ({ page }) => {
  await week(page);
  const [sBox, cBox] = [page.getByRole("checkbox", { name: "Include season" }), page.getByRole("checkbox", { name: "Include cycle phase" })];
  const [season, cycle] = [page.getByRole("combobox", { name: "Season" }), page.getByRole("combobox", { name: "Cycle phase" })];
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(sBox).toBeChecked();
  await expect(cBox).not.toBeChecked();
  await expect(season).toHaveText("Winter");
  const pill = (l: Locator) => l.evaluate((e) => { let p: HTMLElement = e as HTMLElement; while (getComputedStyle(p).backgroundColor === "rgba(0, 0, 0, 0)") p = p.parentElement!; const s = getComputedStyle(p); const r = p.getBoundingClientRect(); return { bg: s.backgroundColor, round: parseFloat(s.borderTopLeftRadius) >= r.height / 2 - 1, svg: p.querySelectorAll("svg").length, x: r.left }; });
  const on = await pill(season);
  expect(on.round).toBe(true);
  expect(on.svg, "an icon and the arrow").toBeGreaterThanOrEqual(2);
  const c = await box(sBox);
  expect(c.x + c.width).toBeLessThanOrEqual(on.x);
  expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(44);
  expect((await pill(cycle)).bg, "off is grey").not.toBe(on.bg);
  await pickFromPill(cycle, "Luteal"); // choosing one turns it on
  await expect(cBox).toBeChecked();
  await sBox.click();
  await kept(page);
  await expect(sBox).not.toBeChecked();
  await expect(cBox).toBeChecked();
  const text = await copied(page);
  expect(text).not.toMatch(/^Season:/m);
  expect(text).toMatch(/Cycle phase: Luteal/);
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const add = (page: Page) => page.getByRole("button", { name: "Add photos" });

test("R6-37 'Additional media': a dotted camera square, and the photos line up beside it", async ({ page }) => {
  await week(page);
  await expect(page.getByRole("heading", { name: "Additional media" })).toBeVisible();
  await expect(page.getByText(/Nourish or health/)).toHaveCount(0);
  const s = await add(page).evaluate((e) => { const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return { style: c.borderTopStyle, w: r.width, h: r.height, svg: e.querySelectorAll("svg").length, text: (e as HTMLElement).innerText.trim() }; });
  expect(s).toMatchObject({ style: "dashed", svg: 1, text: "" });
  expect(Math.abs(s.w - s.h)).toBeLessThanOrEqual(1);
  const chooser = page.waitForEvent("filechooser");
  await add(page).click();
  const names = ["mon.png", "tue.png", "wed.png", "thu.png", "fri.png"];
  await (await chooser).setFiles(names.map((name) => ({ name, mimeType: "image/png", buffer: PNG })));
  const imgs = page.locator("[data-media] img");
  await expect(imgs).toHaveCount(5);
  const cam = await box(add(page));
  let x = cam.x + cam.width;
  for (let i = 0; i < 5; i++) {
    const b = await box(imgs.nth(i));
    expect(Math.abs(b.y - cam.y), "same row").toBeLessThanOrEqual(1);
    expect(Math.abs(b.width - cam.width), "same size").toBeLessThanOrEqual(1);
    expect(b.x).toBeGreaterThanOrEqual(x);
    x = b.x + b.width;
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "only the row scrolls").toBe(true);
  const rm = page.getByRole("button", { name: "Remove tue.png" });
  const r = await box(rm);
  expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
  await rm.click();
  await expect(imgs).toHaveCount(4);
  expect(await copied(page)).toContain("Media: 4 photos");
});

test("R6-38 what is already saved on her phone survives the new page", async ({ page }) => {
  await week(page, { text: { how: "Hungry", leftovers: "Rice" }, notes: "Friends over", prefs: "Salmon", avoid: "Cilantro", goals: ["Lose fat"], activity: "Active", weight: "138", season: "auto", seasonOn: true, cycle: "luteal", cycleOn: true });
  const text = await copied(page);
  for (const v of ["Hungry", "Rice", "Friends over", "Salmon", "Cilantro", "Goals: Lose fat", "Active", "138", "Season: Winter", "Cycle phase: Luteal"]) expect(text).toContain(v);
});
