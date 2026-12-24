/**
 * Feedback round 5c (2026-12-22): Add photos on "Your week", option A, which Ellie picked: "A, like an email".
 * Her words before that: "more of a like drag and drop add photos, like attach photos, almost like email", "a little bit
 * more minimal". Mock: design-loop/feedback-r5/references.html. A paperclip row with no box; each photo is one line with
 * a small thumbnail, its name and an x. Replaces R3-media (the dashed box).
 */
/**
 * Round 6 replaced the email-style rows: "instead of add photos, it should be like one of those dotted squares with like
 * the camera button inside. And then as you add, the photo should line up there." Same intents, new shape.
 */
import { expect, test, type Page } from "@playwright/test";
import { DS, pinClock, reseed } from "./helpers";

test.beforeEach(() => reseed());
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const LONG = "a-very-long-screenshot-name-from-nourish-that-would-never-fit-on-one-line-of-a-phone.png";
const file = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

async function open(page: Page) {
  await pinClock(page);
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Plan next week" })).toBeVisible();
}
const add = (page: Page) => page.getByRole("button", { name: "Add photos", exact: true });
const photo = (page: Page, name: string) => page.locator("[data-media]").getByRole("img", { name, exact: true });
async function pick(page: Page, ...names: string[]) {
  const chooser = page.waitForEvent("filechooser");
  await add(page).click();
  await (await chooser).setFiles(names.map(file));
}

test("R5c-1 empty: just the camera square, lined up with its heading, no photos", async ({ page }) => {
  await open(page);
  expect(await add(page).evaluate((el) => el.querySelectorAll("svg").length)).toBe(1);
  const b = (await add(page).boundingBox())!;
  expect(b.height).toBeGreaterThanOrEqual(44);
  const head = (await page.getByRole("heading", { level: 2, name: "Additional media" }).boundingBox())!;
  expect(Math.abs(b.x - head.x), "the square lines up with the heading").toBeLessThanOrEqual(2);
  await expect(page.locator("[data-media] img")).toHaveCount(0);
});

test("R5c-2 each photo has its own picture and x; long names don't break the page", async ({ page }) => {
  await open(page);
  await pick(page, "nourish-monday.png", LONG);
  await pick(page, "nourish-tuesday.png");
  for (const n of ["nourish-monday.png", LONG, "nourish-tuesday.png"]) {
    const img = photo(page, n);
    await expect(img).toHaveCount(1);
    await img.scrollIntoViewIfNeeded();
    const x = (await page.getByRole("button", { name: `Remove ${n}` }).boundingBox())!;
    expect(Math.min(x.width, x.height)).toBeGreaterThanOrEqual(44);
    // Still a live picture after more were added.
    expect(await img.evaluate(async (el: HTMLImageElement) => (await fetch(el.src).then((q) => q.ok).catch(() => false)) && el.naturalWidth > 0)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("R5c-3 the x removes just that photo, and the copy says how many are attached", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => void ((window as any).__copied = t) } });
  });
  await open(page);
  await pick(page, "one.png", "two.png", "three.png");
  await page.getByRole("button", { name: "Remove two.png" }).click();
  await expect(photo(page, "two.png")).toHaveCount(0);
  await expect(photo(page, "one.png")).toHaveCount(1);
  await expect(photo(page, "three.png")).toHaveCount(1);
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied ?? "")).toContain("Media: 2 photos");
});

test("R5c-4 'drag and drop': on a computer, images dropped on Additional media are attached; other files are ignored", async ({ page }) => {
  await open(page);
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(["x"], "dropped.png", { type: "image/png" }));
    d.items.add(new File(["x"], "notes.txt", { type: "text/plain" }));
    return d;
  });
  await add(page).dispatchEvent("dragover", { dataTransfer: dt });
  await add(page).dispatchEvent("drop", { dataTransfer: dt });
  await expect(photo(page, "dropped.png")).toHaveCount(1);
  await expect(photo(page, "notes.txt")).toHaveCount(0);
});
