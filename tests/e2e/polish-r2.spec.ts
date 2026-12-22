/**
 * Polish round 2 (2026-12-22): four small bugs found while reviewing real data on iPhone 13.
 *  P1 recipe sheet: the bottom kcal/servings row must be fully inside the viewport when scrolled to the end.
 *  P2 ingredient rows: a lone quantity ("1") must not leave a wide gap before the name (<= 12px).
 *  P3 Orbit: the "+" tile is fully on-screen or fully off-screen at rest, never cut by the edge.
 *  P4 bottom island: scrolled to the very end, the last content sits above the nav island
 *     (Plan, Groceries) and clear of the bottom edge on "Your week".
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

const SAFE_BOTTOM = 34; // iPhone home-indicator inset, emulated through CDP

async function withSafeArea(page: Page) {
  try {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: SAFE_BOTTOM } });
  } catch {
    /* older Chromium: the tests still hold without the inset */
  }
}

async function recipes(page: Page) {
  await pinClock(page);
  await page.goto(`/?view=recipes&${DS}`);
  await expect(page.getByRole("option").first()).toBeVisible();
}

/** Turn the orbit with the arrow keys until the pick is `title`, then open it. */
async function openSheet(page: Page, title: string) {
  await recipes(page);
  await page.getByRole("listbox").focus();
  for (let i = 0; i < 12; i++) {
    const sel = await page.locator('[role="option"][aria-selected="true"]').getAttribute("aria-label");
    if (sel === title) break;
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(450);
  }
  await page.locator('[role="option"][aria-selected="true"]').click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.waitForTimeout(700);
}

const LEMON = "Lemon herb roast chicken";

test("P1 recipe sheet: scrolled to the end, the kcal/servings row is fully inside the viewport", async ({ page }) => {
  await openSheet(page, LEMON);
  await withSafeArea(page);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("group", { name: "Servings" })).toBeVisible();
  await sheet.evaluate((d) => {
    for (const el of d.querySelectorAll<HTMLElement>("*")) if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(300);
  const vh = page.viewportSize()!.height;
  const last = await sheet.evaluate((d) => {
    const row = d.querySelector('[aria-label="Servings"]')!.parentElement!;
    const r = row.getBoundingClientRect();
    const kcal = d.querySelector('[aria-label="Calories by ingredient"]')!.getBoundingClientRect();
    return { bottom: Math.max(r.bottom, kcal.bottom), top: Math.min(r.top, kcal.top) };
  });
  expect(last.top, "row starts on screen").toBeGreaterThanOrEqual(0);
  // Clear of the home indicator plus 24px of air (the same 1.5rem the nav island keeps from the edge).
  expect(last.bottom, `row bottom ${last.bottom} vs viewport ${vh}`).toBeLessThanOrEqual(vh - SAFE_BOTTOM - 24);
});

test("P2 ingredient rows: a lone quantity leaves at most 12px before the name", async ({ page }) => {
  await openSheet(page, LEMON);
  const sheet = page.getByRole("dialog");
  const row = sheet.getByRole("button", { name: /^1\s+lemon/ });
  await expect(row).toBeVisible();
  const gap = await row.evaluate((btn) => {
    const [qty, name] = [btn.children[0] as HTMLElement, btn.children[1] as HTMLElement];
    const range = document.createRange();
    range.selectNodeContents(qty);
    const qEnd = range.getBoundingClientRect().right;
    return name.getBoundingClientRect().left - qEnd;
  });
  expect(gap, `gap ${gap}px`).toBeLessThanOrEqual(12);
});

test("P3 Orbit: the + tile is fully on-screen or fully off-screen at every resting position", async ({ page }) => {
  await recipes(page);
  const vw = page.viewportSize()!.width;
  const check = async (label: string) => {
    await page.waitForTimeout(1300);
    const b = (await page.getByRole("option", { name: "Add recipe" }).boundingBox())!;
    const inside = b.x >= -0.5 && b.x + b.width <= vw + 0.5;
    const outside = b.x + b.width <= 0.5 || b.x >= vw - 0.5;
    expect(inside || outside, `${label}: + tile spans ${Math.round(b.x)}..${Math.round(b.x + b.width)} of ${vw}`).toBe(true);
  };
  await check("initial");
  await page.getByRole("listbox").focus();
  await page.keyboard.press("ArrowLeft");
  await check("+ selected");
  await page.keyboard.press("ArrowRight");
  await check("back to first recipe");
  await page.keyboard.press("ArrowRight");
  await check("second recipe");
});

/** Scroll everything to the end; return the lowest bottom of in-flow content and the island's top (if any). */
async function endOfPage(page: Page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll<HTMLElement>("body *")) if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Primary"]');
    const island = nav && [nav, ...nav.querySelectorAll<HTMLElement>("*")].find((x) => getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)");
    const fixed = (el: Element) => { for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).position === "fixed") return true; return false; };
    let bottom = 0;
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      if (nav?.contains(el) || fixed(el) || el.closest("nextjs-portal")) continue;
      const s = getComputedStyle(el);
      if (s.visibility === "hidden" || s.display === "none" || s.display === "contents") continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.top >= innerHeight + 4000) continue;
      // Real content only: text, buttons, links, images, inputs.
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own && !/^(BUTTON|A|IMG|INPUT|TEXTAREA|SELECT|SVG)$/i.test(el.tagName)) continue;
      bottom = Math.max(bottom, r.bottom);
    }
    return { bottom, islandTop: island ? island.getBoundingClientRect().top : null, vh: innerHeight };
  });
}

for (const [name, url, ready] of [
  ["Plan", `/?${DS}`, (p: Page) => expect(p.locator("article").first()).toBeVisible()],
  ["Groceries", `/groceries?list=week&${DS}`, (p: Page) => expect(p.getByRole("navigation", { name: "Primary" })).toBeVisible()],
  ["Your week", `/plan/import?${DS}`, (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Your week" })).toBeVisible()],
] as const) {
  test(`P4 ${name}: scrolled to the end, the last content sits above the island`, async ({ page }) => {
    await pinClock(page);
    await page.goto(url);
    await withSafeArea(page);
    await ready(page);
    await page.waitForTimeout(600);
    const e = await endOfPage(page);
    const limit = e.islandTop ?? e.vh - SAFE_BOTTOM;
    expect(e.bottom, `content bottom ${Math.round(e.bottom)} vs ${e.islandTop ? "island top" : "safe bottom"} ${Math.round(limit)}`).toBeLessThanOrEqual(limit - 4);
  });
}
