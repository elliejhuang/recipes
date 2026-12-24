/** Round 6g, on the screen: what the second separate grader found on 2026-12-23. */
import { expect, test } from "@playwright/test";
import { reseed, sandboxQuery as sql } from "./helpers";

test.beforeEach(() => reseed());

test("a timer dismissed in voice mode stays dismissed", async ({ page }) => {
  const [id, title] = sql("select id, title from plan_meals where status = 'queued' order by date, position limit 1").split("|");
  await page.goto("/");
  await page.evaluate(([i, t]) => localStorage.setItem(`recipe-box:cook@1:${i}`, JSON.stringify({ at: Date.now(), step: 0, timerEnd: Date.now() - 2000, title: t, ingredients: [] })), [id, title]);
  const up = page.getByRole("alert").filter({ hasText: "Time's up" });
  await expect(up).toBeVisible();
  // Into voice mode without a full page load, the way a tap on the tab bar goes.
  await page.evaluate((i) => (window as unknown as { next: { router: { push(u: string): void } } }).next.router.push(`/cook/${i}`), id);
  await page.getByRole("button", { name: "Dismiss timer" }).click();
  await expect(page.getByRole("button", { name: "Dismiss timer" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Made it" }).first()).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(up).toHaveCount(0);
});

test("a timer set hours ago still rings when it ends", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("recipe-box:cook@1:9001", JSON.stringify({ at: Date.now() - 6 * 3600_000, step: 0, timerEnd: Date.now() + 1500, title: "Braised beef", ingredients: [] })));
  await expect(page.getByRole("alert").filter({ hasText: "Braised beef" })).toBeVisible({ timeout: 8000 });
});
