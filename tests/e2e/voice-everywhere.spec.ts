/**
 * Ellie, 2026-12-23: "voice mode should stay in the bottom bar even when we're not on plan", "I don't want it to be a
 * hold to talk ... when you tap into voice mode, it's just like always recording you after that", and "the voice button
 * is like in the corner" of a card opened to cook. Phone speech is replaced with recorders.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, SANDBOX_TODAY, pinClock, reseed, sandboxQuery as sql } from "./helpers";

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
const voice = (p: Page) => p.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Voice mode" });

for (const [tab, url, back] of [["Recipes", "/?view=recipes", "/?view=recipes"], ["Groceries", "/groceries?list=week", "/groceries?list=week"]] as const)
  test(`${tab}: the voice button opens the next meal already listening, and closing comes back`, async ({ page }) => {
    await phone(page);
    await pinClock(page);
    await page.goto(`${url}&${DS}`);
    await voice(page).click();
    await page.waitForURL(/\/cook\/\d+\?/);
    const id = page.url().match(/\/cook\/(\d+)/)![1];
    expect(sql(`select date from plan_meals where id = ${id}`)).toBe(SANDBOX_TODAY);
    await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
    expect(await starts(page)).toBe(1);
    await page.getByRole("link", { name: "Close voice mode" }).click();
    await page.waitForURL((u) => u.pathname + u.search === back);
  });

test("Plan with nothing left keeps the voice button, which says there is nothing to cook", async ({ page }) => {
  sql("update plan_meals set status = 'done' where status = 'queued'");
  await pinClock(page);
  await page.goto(`/?${DS}`);
  await voice(page).click();
  await expect(page.getByRole("heading", { name: "Nothing to cook yet" })).toBeVisible();
});

test("an open card has a voice button in its corner for that meal; a closed one doesn't", async ({ page }) => {
  await phone(page);
  await pinClock(page);
  await page.goto(`/?${DS}`);
  const card = page.locator("article").nth(1);
  const orb = card.getByRole("link", { name: "Cook with voice" });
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
  await expect(page.getByRole("button", { name: "Stop listening" })).toBeVisible();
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
