/**
 * Ellie, 2026-12-26: voice mode "doesn't need to live in the bottom right bar anymore. Just on the recipe that you tap
 * open", in the recipe's colour, and it doesn't listen until asked. Still true from 2026-12-23: "I don't want it to be a
 * hold to talk ... when you tap into voice mode, it's just like always recording you after that", and "the voice button
 * is like in the corner" of a card opened to cook. Phone speech is replaced with recorders.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());
test.afterAll(() => reseed());

async function phone(page: Page) {
  await page.addInitScript(() => {
    const w = window as any;
    w.__rec = { starts: 0, last: null };
    w.SpeechRecognition = class {
      onresult: any = null; onerror: any = null; onend: any = null;
      start() { w.__rec.starts++; w.__rec.last = this; }
      stop() {}
      abort() {}
    };
    w.webkitSpeechRecognition = w.SpeechRecognition;
    w.__spoken = [];
    w.SpeechSynthesisUtterance = class { text: string; onstart: any = null; onend: any = null; onerror: any = null; constructor(t: string) { this.text = t; } };
    Object.defineProperty(window, "speechSynthesis", {
      value: { getVoices: () => [], speak(u: any) { if (!u.text.trim()) return; w.__cur = u; w.__spoken.push(u.text); setTimeout(() => u.onstart?.({}), 20); }, cancel() {} },
    });
  });
}
const starts = (p: Page) => p.evaluate(() => (window as any).__rec.starts as number);

for (const [tab, url] of [["Plan", "/?"], ["Recipes", "/?view=recipes&"], ["Groceries", "/groceries?list=week&"]] as const)
  test(`${tab}: the bar holds only the three tabs, no voice button`, async ({ page }) => {
    await pinClock(page);
    await page.goto(`${url}${DS}`);
    const bar = page.getByRole("navigation", { name: "Primary" });
    await expect(bar.getByRole("link")).toHaveText(["Plan", "Recipes", "Groceries"]);
    const widths = await bar.getByRole("link").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  });

/** WCAG contrast of an element's text on a ground. */
const contrast = (page: Page, sel: string, ground: string) =>
  page.locator(sel).first().evaluate((el, ground) => {
    const lum = (c: string) => {
      const [r, g, b] = c.match(/[\d.]+/g)!.slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(getComputedStyle(el).color), lum(ground)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  }, ground);

for (const [period, ground] of [["breakfast", "rgb(251, 218, 221)"], ["snack", "rgb(221, 232, 208)"], ["dinner", "rgb(232, 216, 238)"]] as const)
  test(`cooking a ${period} takes its card's colour, and the words still read on it`, async ({ page }) => {
    await pinClock(page);
    const id = sql(`select id from plan_meals where status = 'queued' order by id limit 1`);
    sql(`update plan_meals set period = '${period}' where id = ${id}`);
    await page.goto(`/?${DS}`);
    await expect(page.locator(`article:has([data-meal-toggle="${id}"]) .overflow-hidden`).first()).toHaveCSS("background-color", ground);
    await page.goto(`/cook/${id}?${DS}`);
    await expect(page.locator("[data-cook-screen]")).toHaveCSS("background-color", ground);
    for (const sel of ["h1", "[data-step]:not([aria-current])", '[aria-label="Talk"] p']) expect(await contrast(page, sel, ground), sel).toBeGreaterThanOrEqual(4.5);
  });

test("an open card's corner button opens that meal on its ingredients, with the microphone off until a tap", async ({ page }) => {
  await phone(page);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const card = page.locator("article").nth(1);
  const orb = card.getByRole("link", { name: "Start cooking" });
  await expect(orb).toHaveCount(0);
  await card.locator("[data-meal-toggle]").click();
  await expect(orb).toBeVisible();
  await page.waitForTimeout(400);
  const [c, o, t] = [await card.boundingBox(), await orb.boundingBox(), await card.locator("[data-meal-title]").boundingBox()];
  expect(o!.width).toBeGreaterThanOrEqual(44);
  expect(c!.x + c!.width - (o!.x + o!.width)).toBeLessThanOrEqual(16);
  expect(o!.y - c!.y).toBeLessThanOrEqual(16);
  // Clear of the title: only the 4px of tap area around the orb may reach its line.
  expect(o!.y + o!.height - 4).toBeLessThanOrEqual(t!.y + 1);
  await orb.click();
  await page.waitForURL(new RegExp(`/cook/${await card.getAttribute("data-meal-card").catch(() => "\\d+")}`));
  await expect(page.getByRole("button", { name: "Show Ingredients page" })).toHaveAttribute("aria-current", "true");
  await page.waitForTimeout(1000);
  await expect(page.getByText("Tap the fig to talk")).toBeVisible();
  expect(await starts(page)).toBe(0);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
  expect(await starts(page)).toBe(1);
});

test("one tap keeps listening through several questions and long quiet spells", async ({ page }) => {
  await phone(page);
  await page.goto(`/cook/preview?${DS}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  for (let i = 1; i <= 3; i++) {
    await expect.poll(() => starts(page)).toBe(2 * i - 1);
    // Nothing said for a while: the phone ends the listen, and it opens again without a tap.
    await page.evaluate(() => { const r = (window as any).__rec.last; r.onerror({ error: "no-speech" }); r.onend(); });
    await expect.poll(() => starts(page)).toBe(2 * i);
    await page.evaluate(() => (window as any).__rec.last.onresult({ results: [Object.assign([{ transcript: "next step" }], { isFinal: true })] }));
    await expect.poll(() => page.evaluate(() => (window as any).__spoken.length)).toBe(i);
    await page.evaluate(() => (window as any).__cur.onend());
  }
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
});

test("in the iPhone app: a quiet kitchen isn't mistaken for a dead mic, and a failed reply says why", async ({ page }) => {
  await phone(page);
  await page.goto(`/cook/preview?${DS}`);
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect.poll(() => starts(page)).toBe(1);
  // The app reports in every 4 seconds while sound reaches it; without that this shows "Tap to talk" at 12.
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(3500);
    await page.evaluate(() => (window as any).__rec.last.onalive());
  }
  await expect(page.getByText("Tap to talk")).toHaveCount(0);
  expect(await starts(page)).toBe(1);
  await page.evaluate(() => (window as any).__rec.last.onresult({ results: [Object.assign([{ transcript: "next step" }], { isFinal: true })] }));
  await expect.poll(() => page.evaluate(() => (window as any).__spoken.length)).toBe(1);
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as any).__cur.onerror({ error: "synthesis-failed", detail: "never started, Speaker, volume 40%" }));
  await expect(page.getByText(/No sound\?/)).toBeVisible();
  await expect(page.getByText("never started, Speaker, volume 40%")).toBeVisible();
  // And it goes back to listening.
  await expect.poll(() => starts(page)).toBe(2);
});

test("doubled by voice, then on the card: voice mode shows it doubled once, not twice", async ({ page }) => {
  await phone(page);
  await pinClock(page);
  const [id, recipe] = sql("select m.id || ' ' || m.recipe_id from plan_meals m where m.status = 'queued' order by m.id limit 1").split(" ");
  sql(`delete from ingredients where recipe_id = ${recipe} and raw !~ '^[0-9]+ g '`);
  const first = page.getByRole("region", { name: "Ingredients" }).locator("[data-line]").first();
  await page.goto(`/cook/${id}?page=ingredients&${DS}`);
  const grams = async () => parseFloat(await first.innerText());
  const one = await grams();
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect.poll(() => starts(page)).toBe(1);
  await page.evaluate(() => (window as any).__rec.last.onresult({ results: [Object.assign([{ transcript: "double the recipe" }], { isFinal: true })] }));
  await expect.poll(grams).toBe(2 * one);
  await page.reload();
  await expect.poll(grams).toBe(2 * one);
  sql(`update ingredients set raw = (split_part(raw, ' ', 1)::int * 2) || substr(raw, strpos(raw, ' ')), quantity = quantity * 2 where recipe_id = ${recipe}`);
  await page.reload();
  await page.waitForTimeout(1500);
  expect(await grams()).toBe(2 * one);
});
