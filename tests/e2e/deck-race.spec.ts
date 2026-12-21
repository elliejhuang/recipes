import { expect, test } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

test("B7: Made it on a just-swapped card marks the swapped-in meal done, even on a slow connection", async ({ page }) => {
  await pinClock(page);
  await page.goto(`/?${DS}`);
  // Hold the first server action (the swap) for a moment, as a slow phone connection would.
  let held = false;
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (!held && req.method() === "POST" && req.headers()["next-action"]) {
      held = true;
      await new Promise((r) => setTimeout(r, 1500));
    }
    await route.continue();
  });
  const first = page.locator("article").first();
  await first.getByRole("button", { name: "Swap" }).click();
  const option = page.getByRole("dialog").locator("ul button").first();
  const optionText = (await option.textContent())?.trim() ?? "";
  await option.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator("article").first().getByRole("button", { name: "Made it" }).click();
  await page.getByRole("button", { name: "Save and close" }).click();
  const doneTitle = () => sandboxQuery("select coalesce(string_agg(title, '|'), '') from plan_meals where status = 'done'");
  await expect.poll(doneTitle, { timeout: 10000 }).not.toBe("");
  // The meal she marked is the one the card showed: the swapped-in option.
  expect(optionText.startsWith(doneTitle())).toBe(true);
});
