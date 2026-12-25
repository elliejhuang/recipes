import { execSync } from "node:child_process";
import { expect, type Locator, type Page } from "@playwright/test";

/** The day the sandbox week is seeded around (a Wednesday). Matches tests/sandbox/seed.mts. */
export const SANDBOX_TODAY = "2026-12-16";

/** Freeze the browser clock at noon on SANDBOX_TODAY, before any navigation. */
export async function pinClock(page: Page, iso = SANDBOX_TODAY, hour = 12) {
  const [y, m, d] = iso.split("-").map(Number);
  await page.clock.setFixedTime(new Date(y, m - 1, d, hour));
}

/** Put the sandbox back to the seeded state (truncate + reseed). */
export function reseed() {
  execSync("bash -c 'source tests/sandbox/env.sh && npx tsx tests/sandbox/seed.mts'", { stdio: "ignore" });
}

/** Collects console errors and failed requests so a test can assert a clean page. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Download the React DevTools|favicon|images\.unsplash/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return errors;
}

/** Hide dev-only overlays (Markbot) so they don't intercept clicks. */
export const DS = "ds-preview=1";

/** One value from the sandbox database (psql -At). Sandbox only: env.sh points at 127.0.0.1:54329. */
export function sandboxQuery(query: string): string {
  return execSync(`bash -c 'source tests/sandbox/env.sh && $PG_BIN/psql "$DATABASE_URL" -At -c "$0"' ${JSON.stringify(query)}`, { encoding: "utf8" }).trim();
}

/** Opens a pill menu (Season, Cycle phase) and picks one of its choices. */
export async function pickFromPill(pill: Locator, choice: string) {
  await pill.click();
  await pill.page().getByRole("option", { name: choice, exact: true }).click();
}

/** The choices a pill menu offers; closes it again. */
export async function pillChoices(pill: Locator) {
  await pill.click();
  const all = await pill.page().getByRole("option").allInnerTexts();
  await pill.press("Escape");
  return all.map((t) => t.trim());
}

/** Plan's switch: To make, Skipped, Made. Opens one and hands back its list. The first tap can land before the page is listening. */
export async function weekTab(page: Page, name: "To make" | "Skipped" | "Made") {
  const tab = page.getByRole("tab", { name: new RegExp(`^${name}`) });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 500 });
  }).toPass();
  return page.getByRole("tabpanel", { name: new RegExp(`^${name}`) });
}
