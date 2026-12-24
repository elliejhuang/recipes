/**
 * Feedback round 1 (2026-12-21): Ellie's notes on the meal plan, groceries and
 * recipes. One test per line of feedback that asks for a change; the lines that
 * ask for mockups (nav style, shorter tab name, wheel look and the add-recipe
 * plus on it, wheel position, Import week form) wait for her pick and aren't
 * tested here.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());

const LEMON = "rgb(239, 235, 192)";

async function plan(page: Page) {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await expect(page.locator("article").first()).toBeVisible();
}

/** The first card that is closed and not the "next up" one, so it starts collapsed. */
const closedCard = (page: Page) => page.locator("article:has([data-meal-toggle][aria-expanded=false])").nth(1);

async function drag(page: Page, el: ReturnType<Page["locator"]>, dx: number, release = true) {
  const box = (await el.boundingBox())!;
  const y = box.y + 60;
  const x0 = box.x + box.width / 2;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 + (dx * i) / 12, y);
    await page.waitForTimeout(16);
  }
  if (release) await page.mouse.up();
}

async function dragMiddle(page: Page, el: ReturnType<Page["locator"]>, dx: number, release = true) {
  const box = (await el.boundingBox())!;
  const y = box.y + box.height / 2; // sampling: rows are 44px now, so 60px down was the next item
  const x0 = box.x + box.width / 2;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x0 + (dx * i) / 12, y);
    await page.waitForTimeout(16);
  }
  if (release) await page.mouse.up();
}

test("R1-1 'delete the daily calories': no daily totals above the cards", async ({ page }) => {
  await plan(page);
  await expect(page.locator('section[aria-label="Today"]')).toHaveCount(0);
  const firstCardTop = (await page.locator("article").first().boundingBox())!.y;
  // Nothing that reads like a daily target ("/ 2,100") sits above the first card.
  const targets = await page.getByText(/\/\s*[\d,]{3,}/).evaluateAll((els, top) => els.filter((e) => e.getBoundingClientRect().y < top).length, firstCardTop);
  expect(targets).toBe(0);
});

test("R1-2 'just have the number there': cards show macros as numbers, no rings", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  await expect(card.locator("circle")).toHaveCount(0);
  const text = (await card.innerText()).toLowerCase();
  expect(text).toMatch(/\d[\d,]*\s*(cal|kcal)/);
  expect(text).toMatch(/\d+\s*g\s*protein|protein\s*\d+/);
  expect(text).toMatch(/fiber/);
});

test("R1-3 'I don't love the arrow': no chevron, collapsed card previews ingredients with a fade", async ({ page }) => {
  await plan(page);
  await expect(page.locator("article .lucide-chevron-down, article .lucide-chevron-up")).toHaveCount(0);
  const card = closedCard(page);
  await expect(card.locator("[data-meal-toggle]")).toHaveAttribute("aria-expanded", "false");
  // The first ingredient line shows while closed…
  const preview = card.locator("li").first();
  await expect(preview).toBeVisible();
  // …inside something that fades out (a gradient mask).
  const faded = await preview.evaluate((el) => {
    for (let n: Element | null = el; n && n.tagName !== "ARTICLE"; n = n.parentElement) {
      const s = getComputedStyle(n);
      const m = s.maskImage || s.getPropertyValue("-webkit-mask-image");
      if (/gradient/.test(m)) return true;
    }
    return false;
  });
  expect(faded).toBe(true);
});

test("R1-4 'a smooth glide open': the title stays put and the card grows over several frames", async ({ page }) => {
  await plan(page);
  const card = closedCard(page);
  await card.scrollIntoViewIfNeeded();
  const samples = await card.evaluate(async (art) => {
    const title = art.querySelector("[data-meal-title]") as HTMLElement;
    const toggle = art.querySelector("[data-meal-toggle]") as HTMLElement;
    const out: { h: number; t: number }[] = [];
    toggle.click();
    const t0 = performance.now();
    while (performance.now() - t0 < 700) {
      await new Promise((r) => requestAnimationFrame(r));
      out.push({ h: art.getBoundingClientRect().height, t: title.getBoundingClientRect().top - art.getBoundingClientRect().top });
    }
    return out;
  });
  const ts = samples.map((s) => s.t);
  expect(Math.max(...ts) - Math.min(...ts)).toBeLessThanOrEqual(1);
  const hs = samples.map((s) => Math.round(s.h));
  for (let i = 1; i < hs.length; i++) expect(hs[i]).toBeGreaterThanOrEqual(hs[i - 1] - 1);
  // A glide, not a snap: many distinct heights and no single jump over 40% of the growth.
  const growth = hs.at(-1)! - hs[0];
  expect(growth).toBeGreaterThan(40);
  expect(new Set(hs).size).toBeGreaterThanOrEqual(6);
  const biggest = Math.max(...hs.slice(1).map((h, i) => h - hs[i]));
  expect(biggest).toBeLessThanOrEqual(growth * 0.4);
});

test("R1-5a a short swipe left leaves Swap and Skip showing; Swap opens the swap sheet", async ({ page }) => {
  await plan(page);
  const card = page.locator('article[aria-label^="Lunch:"]').first();
  await card.scrollIntoViewIfNeeded();
  await drag(page, card, -100);
  // Both stay after release, and nothing happens until one is tapped.
  await expect(card.locator('[data-swipe-action="swap"]')).toBeVisible();
  await expect(card.locator('[data-swipe-action="skip"]')).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await card.locator('[data-swipe-action="swap"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").locator("ul button").first()).toBeVisible();
});

test("R1-5b Skip skips, and keeps the Undo toast (round 9: by a tap, never by a full swipe)", async ({ page }) => {
  await plan(page);
  const card = page.locator('article[aria-label^="Lunch:"]').first();
  const label = await card.getAttribute("aria-label");
  await card.scrollIntoViewIfNeeded();
  await drag(page, card, -190);
  await expect(page.locator('[data-swipe-action="skip"]')).toBeVisible();
  // Sampling fix (re-locked): the sandbox queues several lunches with the same
  // title, so count cards with this label rather than expecting none/one.
  const same = page.locator(`article[aria-label="${label}"]`);
  const before = await same.count();
  await card.locator('[data-swipe-action="skip"]').click();
  await expect(same).toHaveCount(before - 1);
  await expect(page.locator("[data-toast-undo]")).toBeVisible();
  await page.locator("[data-toast-undo]").click();
  await expect(same).toHaveCount(before);
});

test("R1-5c swipe right is Made it", async ({ page }) => {
  await plan(page);
  const card = page.locator("article").first();
  await drag(page, card, 220);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText(/how did it go/i);
});

test("R1-6 'change that to like an apple': the Groceries tab icon is an apple", async ({ page }) => {
  await plan(page);
  const tab = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: /groceries/i });
  await expect(tab.locator(".lucide-apple")).toHaveCount(1);
});

/** An item's name: the dot's label, or (before this round) the row's first text. */
const itemName = (box: ReturnType<Page["locator"]>) =>
  box.evaluate((el) => el.getAttribute("aria-label") ?? el.querySelector("span:nth-child(2)")?.textContent ?? "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function groceries(page: Page) {
  await page.goto(`/groceries?list=week&${DS}`);
  await expect(page.getByRole("checkbox").first()).toBeVisible();
}

test("R1-8a groceries: blue page with a white rounded sheet inset from the sides", async ({ page }) => {
  await groceries(page);
  const sheet = await page.getByRole("checkbox").first().evaluate((el) => {
    // Nearest ancestor with an opaque white background is the sheet.
    for (let n = el.parentElement; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundColor === "rgb(255, 255, 255)") {
        const r = n.getBoundingClientRect();
        let bg = "";
        for (let p = n.parentElement; p; p = p.parentElement) {
          const c = getComputedStyle(p).backgroundColor;
          if (c && c !== "rgba(0, 0, 0, 0)") { bg = c; break; }
        }
        if (!bg) bg = getComputedStyle(document.body).backgroundColor;
        return { left: r.left, right: innerWidth - r.right, radius: parseFloat(s.borderTopLeftRadius), bg };
      }
    }
    return null;
  });
  expect(sheet).not.toBeNull();
  expect(sheet!.left).toBeGreaterThanOrEqual(8);
  expect(sheet!.right).toBeGreaterThanOrEqual(8);
  expect(sheet!.radius).toBeGreaterThanOrEqual(16);
  // Blue behind it: blue channel clearly above red.
  const [r, , b] = sheet!.bg.match(/\d+/g)!.map(Number);
  expect(b - r).toBeGreaterThanOrEqual(20);
});

test("R1-8b groceries: no back arrow, no edit/delete list menu, a Clear button instead", async ({ page }) => {
  await groceries(page);
  await expect(page.getByRole("link", { name: /back/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /back/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);
  await expect(page.getByText(/delete list|edit list/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^clear/i })).toBeVisible();
});

test("R1-8c groceries: swipe an item left to delete it", async ({ page }) => {
  await groceries(page);
  const name = await itemName(page.getByRole("checkbox").first());
  const named = page.getByRole("checkbox", { name: new RegExp(`^${esc(name)}`, "i") });
  const row = page.locator("li").filter({ has: named }).first();
  await dragMiddle(page, row, -250);
  await expect(named).toHaveCount(0);
});

test("R1-8d groceries: an item's name is editable in place and the edit is kept", async ({ page }) => {
  await groceries(page);
  const field = page.getByRole("textbox", { name: "Item" }).first();
  await field.click();
  await field.fill("Meyer lemons");
  await field.press("Enter");
  await page.waitForTimeout(800);
  await page.reload();
  const kept = () =>
    page.getByRole("textbox", { name: "Item" }).evaluateAll((els) => els.some((e) => (e as HTMLInputElement).value === "Meyer lemons" || e.textContent === "Meyer lemons"));
  await expect.poll(kept).toBe(true);
});

test("R1-8e groceries: tapping the dot checks an item off and it moves to the bottom of its section", async ({ page }) => {
  await groceries(page);
  const first = page.getByRole("checkbox").first();
  const name = await itemName(first);
  await first.click();
  const box = page.getByRole("checkbox", { name: new RegExp(`^${esc(name)}`, "i") });
  await expect(box).toHaveAttribute("aria-checked", "true");
  const isLastInSection = await box.evaluate((el) => {
    const list = el.closest("ul")!;
    const boxes = [...list.querySelectorAll('[role="checkbox"]')];
    return boxes.at(-1) === el;
  });
  expect(isLastInSection).toBe(true);
});

test("R1-8f groceries: no aisle sections, and Add is the next line under the items", async ({ page }) => {
  // Round 6 replaced the rest: "get rid of the dividing it by grocery section", "just have an empty bullet there".
  // Round 8, "I would do C": the blank line moved from the top to the end of the list.
  await groceries(page);
  await expect(page.getByText("Produce", { exact: true })).toHaveCount(0);
  const add = (await page.getByLabel("Add to list").boundingBox())!;
  const lastItem = (await page.getByRole("checkbox").last().boundingBox())!;
  expect(add.y).toBeGreaterThan(lastItem.y);
});

async function recipes(page: Page) {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("R1-9a recipes: 'Recipes for [dinner]' with no question mark and no Recipes title", async ({ page }) => {
  await recipes(page);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCount(1);
  await expect(heading).toContainText(/^recipes for/i);
  await expect(heading).not.toContainText("?");
  await expect(page.getByRole("heading", { name: "Recipes", exact: true })).toHaveCount(0);
});

test("R1-9b recipes: the meal dropdown and its menu are yellow with no outline", async ({ page }) => {
  await recipes(page);
  const trigger = page.getByRole("heading", { level: 1 }).getByRole("button");
  const t = await trigger.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopWidth, outline: s.outlineStyle, shadow: s.boxShadow };
  });
  expect(t.bg).toBe(LEMON);
  expect(t.border).toBe("0px");
  await trigger.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const m = await menu.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopWidth };
  });
  expect(m.bg).toBe(LEMON);
  expect(m.border).toBe("0px");
});

test("R1-10 recipes: opening a recipe shows a tall bottom sheet styled like the meal cards", async ({ page }) => {
  await recipes(page);
  const open = page.locator('a[href^="/recipes/"]').filter({ hasNot: page.locator("svg.lucide-plus") });
  const hrefs = await open.evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  await open.nth(hrefs.findIndex((h) => /^\/recipes\/\d+$/.test(h ?? ""))).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await page.waitForTimeout(600);
  const s = await sheet.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { top: r.top, bottom: r.bottom, radius: parseFloat(cs.borderTopLeftRadius), bg: cs.backgroundColor };
  });
  const vh = page.viewportSize()!.height;
  expect(s.top).toBeLessThanOrEqual(vh * 0.2);
  expect(s.top).toBeGreaterThan(0);
  expect(Math.abs(s.bottom - vh)).toBeLessThanOrEqual(2);
  expect(s.radius).toBeGreaterThanOrEqual(20);
  // Card-styled: a pale tint, not plain white.
  expect(s.bg).not.toBe("rgb(255, 255, 255)");
  expect(s.bg).not.toBe("rgba(0, 0, 0, 0)");
  // The recipes view is still underneath: it's a sheet, not a new page.
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
  expect(new URL(page.url()).searchParams.get("view") === "recipes" || /\/recipes\/\d+/.test(page.url())).toBe(true);
});
